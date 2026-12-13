-- What each wine is worth today, from the owner's CellarTracker export.
--
-- The export already carries CellarTracker's values: CTValue (the average of
-- what members paid recently, newer prices weighted more, outliers dropped)
-- and WBValue (recent auction prices). sync-cellartracker saves one value per
-- vintage, for a 750 ml bottle (plus CellarTracker's magnum value when it has
-- one), in the currency CellarTracker gives it.
-- The app converts it to each cellar's currency with fx_rates and scales it
-- for magnums.
--
-- Additive only: new nullable columns, a new table, view columns added at the
-- end, and new functions. Nothing the live app uses changes.

alter table public.vintages
  add column if not exists market_value numeric(12, 2)
    check (market_value is null or market_value > 0),
  add column if not exists market_value_currency char(3),
  add column if not exists market_value_source text
    check (market_value_source is null or market_value_source in ('ct_community', 'ct_auction')),
  add column if not exists market_value_at timestamptz,
  add column if not exists market_value_1500 numeric(12, 2)
    check (market_value_1500 is null or market_value_1500 > 0);
comment on column public.vintages.market_value is
  'Value of one 750 ml bottle today, in market_value_currency (CellarTracker).';
comment on column public.vintages.market_value_1500 is
  'CellarTracker''s own value for a magnum, when it has one (else the app doubles market_value).';
comment on column public.vintages.market_value_source is
  'ct_community: average recent price CellarTracker members paid; ct_auction: recent auction prices.';


-- Exchange rates: how many of a currency one US dollar buys. One row per currency.
create table if not exists public.fx_rates (
  currency   char(3) primary key check (currency ~ '^[A-Z]{3}$'),
  per_usd    numeric(18, 8) not null check (per_usd > 0),
  as_of      date not null,
  updated_at timestamptz not null default now()
);
comment on table public.fx_rates is
  'Units of each currency per 1 USD (European Central Bank rates via frankfurter.app).';
alter table public.fx_rates enable row level security;
drop policy if exists fx_rates_read on public.fx_rates;
create policy fx_rates_read on public.fx_rates for select to authenticated using (true);
grant select on public.fx_rates to authenticated;
insert into public.fx_rates (currency, per_usd, as_of)
values ('USD', 1, current_date)
on conflict (currency) do nothing;


-- Saves the day's exchange rates. Rates are shared by every account, so a
-- rate that moved more than 25% from the saved one is ignored.
create or replace function public.save_fx_rates(p_rates jsonb, p_as_of date)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cur   text;
  v_rate  numeric;
  v_old   numeric;
  v_saved integer := 0;
begin
  if p_rates is null or jsonb_typeof(p_rates) <> 'object' then
    return 0;
  end if;
  for v_cur, v_rate in
    select key, (value #>> '{}')::numeric from jsonb_each(p_rates)
    where jsonb_typeof(value) = 'number'
  loop
    if v_cur !~ '^[A-Z]{3}$' or v_cur = 'USD' or v_rate <= 0 then
      continue;
    end if;
    select per_usd into v_old from public.fx_rates where currency = v_cur;
    if v_old is not null and (v_rate > v_old * 1.25 or v_rate < v_old * 0.75) then
      continue;
    end if;
    insert into public.fx_rates (currency, per_usd, as_of, updated_at)
    values (v_cur, v_rate, coalesce(p_as_of, current_date), now())
    on conflict (currency) do update
      set per_usd = excluded.per_usd, as_of = excluded.as_of, updated_at = now();
    v_saved := v_saved + 1;
  end loop;
  return v_saved;
end;
$$;
revoke all on function public.save_fx_rates(jsonb, date) from public, anon;
grant execute on function public.save_fx_rates(jsonb, date) to authenticated, service_role;


-- Saves CellarTracker values for matched vintages. Runs as the caller, so
-- row-level security keeps it to vintages the caller may edit. A vintage the
-- export no longer values keeps its last value (with its date).
create or replace function public.apply_ct_values(p_values jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_v     jsonb;
  v_value numeric;
  v_mag   numeric;
  v_cur   text;
  v_src   text;
  v_saved integer := 0;
  v_n     integer;
begin
  if p_values is null or jsonb_typeof(p_values) <> 'array' then
    raise exception 'p_values must be an array' using errcode = 'invalid_parameter_value';
  end if;
  for v_v in select * from jsonb_array_elements(p_values) loop
    v_value := round((v_v ->> 'value_750')::numeric, 2);
    v_mag   := round((v_v ->> 'value_1500')::numeric, 2);
    if v_mag is not null and (v_mag <= 0 or v_mag > 20000000) then
      v_mag := null;
    end if;
    v_cur   := upper(coalesce(v_v ->> 'currency', 'USD'));
    v_src   := v_v ->> 'source';
    if v_value is null or v_value <= 0 or v_value > 10000000
       or v_cur !~ '^[A-Z]{3}$' or v_src not in ('ct_community', 'ct_auction') then
      continue;
    end if;
    update public.vintages
    set market_value = v_value,
        market_value_currency = v_cur,
        market_value_source = v_src,
        market_value_1500 = v_mag,
        market_value_at = now()
    where id = (v_v ->> 'vintage_id')::uuid;
    get diagnostics v_n = row_count;
    v_saved := v_saved + v_n;
  end loop;
  return jsonb_build_object('values', v_saved);
end;
$$;
revoke all on function public.apply_ct_values(jsonb) from public, anon;
grant execute on function public.apply_ct_values(jsonb) to authenticated, service_role;


-- The view gains the value and the cellar's currency, added at the end.
create or replace view public.cellar_inventory
with (security_invoker = true)
as
select
  h.id                                   as holding_id,
  h.account_id,
  c.id                                   as cellar_id,
  c.name                                 as cellar_name,
  w.id                                   as wine_id,
  w.name                                 as wine_name,
  w.producer,
  w.country,
  w.region,
  w.appellation,
  w.colour,
  v.id                                   as vintage_id,
  v.year                                 as vintage,
  v.drink_from,
  v.drink_to,
  h.bottle_size_ml,
  public.bottle_size_label(h.bottle_size_ml) as bottle_size_label,
  h.bottle_size_ml <> 750                as is_non_standard_size,
  h.quantity,
  h.quantity_on_order,
  h.unit_price,
  h.currency,
  w.body,
  w.grapes,
  v.drink_window_source,
  w.sub_region,
  v.market_value,
  v.market_value_currency,
  v.market_value_source,
  v.market_value_at,
  c.currency                             as cellar_currency,
  v.market_value_1500
from public.holdings h
join public.cellars  c on c.id = h.cellar_id
join public.vintages v on v.id = h.vintage_id
join public.wines    w on w.id = v.wine_id;
