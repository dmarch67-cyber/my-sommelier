-- Tests for apply_ct_values and save_fx_rates. One transaction, rolled back.

\set ON_ERROR_STOP on
begin;

create function pg_temp.check(ok boolean, what text) returns void
language plpgsql as $$
begin
  if ok is not true then
    raise exception 'FAILED: %', what;
  end if;
  raise notice 'ok - %', what;
end;
$$;
grant execute on function pg_temp.check(boolean, text) to authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000da00', 'dan@example.test', '{}'),
  ('00000000-0000-0000-0000-00000000b0b0', 'other@example.test', '{}');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000da00';

insert into public.cellars (account_id, name, currency)
select a.id, 'Paris', 'EUR' from public.accounts a
join public.account_members m on m.account_id = a.id
where m.user_id = '00000000-0000-0000-0000-00000000da00';

select public.add_bottles(
  (select id from public.cellars limit 1),
  '[{"wine_name": "Alto Moncayo", "vintage": 2009, "quantity": 1},
    {"wine_name": "Alto Moncayo", "vintage": 2009, "quantity": 2, "bottle_size_ml": 1500}]'::jsonb);

create temp table vid as select id from public.vintages limit 1;
grant select on vid to authenticated;

create temp table res as select public.apply_ct_values(jsonb_build_array(
  jsonb_build_object('vintage_id', (select id from public.vintages limit 1),
    'value_750', 46, 'value_1500', 110, 'currency', 'USD', 'source', 'ct_community'),
  jsonb_build_object('vintage_id', (select id from public.vintages limit 1),
    'value_750', -5, 'currency', 'USD', 'source', 'ct_community'),
  jsonb_build_object('vintage_id', (select id from public.vintages limit 1),
    'value_750', 50, 'currency', 'USD', 'source', 'made_up')
)) as r;
grant select on res to authenticated;

select pg_temp.check((select (r ->> 'values')::int from res) = 1, 'one good value saved, bad ones skipped');
select pg_temp.check(
  (select (market_value, market_value_1500, market_value_currency, market_value_source)
          = (46.00, 110.00, 'USD', 'ct_community') from public.vintages limit 1),
  'value, magnum value, currency and source saved');
select pg_temp.check(
  (select bool_and(market_value = 46 and cellar_currency = 'EUR') from public.cellar_inventory),
  'inventory view shows the value and the cellar currency');

select pg_temp.check(public.save_fx_rates('{"EUR": 0.9, "GBP": 0.8, "bad": 2, "USD": 3}'::jsonb, '2026-12-12') = 2,
  'two rates saved, junk skipped');
select pg_temp.check(public.save_fx_rates('{"EUR": 2.0}'::jsonb, '2026-12-13') = 0,
  'a rate that jumps more than 25% is ignored');
select pg_temp.check((select per_usd from public.fx_rates where currency = 'EUR') = 0.9, 'EUR rate kept');
select pg_temp.check((select per_usd from public.fx_rates where currency = 'USD') = 1, 'USD stays 1');

-- Another user cannot set values on Dan's wines.
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000b0b0';
select pg_temp.check(
  (public.apply_ct_values(jsonb_build_array(jsonb_build_object(
    'vintage_id', (select id from vid),
    'value_750', 1, 'currency', 'USD', 'source', 'ct_community'))) ->> 'values')::int = 0,
  'another user changes nothing');
reset role;
select pg_temp.check((select market_value from public.vintages where id = (select id from vid)) = 46,
  'Dan''s value untouched');

rollback;
