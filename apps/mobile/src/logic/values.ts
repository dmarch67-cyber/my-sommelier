/**
 * What wine is worth today. Values come from CellarTracker (saved per vintage
 * for a 750 ml bottle, in CellarTracker's currency); this converts them to a
 * cellar's currency and scales them for magnums. Pure logic, no React.
 */

import { formatPrice, type InventoryRow } from './cellar.ts';

/** How many of each currency one US dollar buys (fx_rates). */
export type Rates = Map<string, number>;

/** amount in `from` → `to`; null when either rate is unknown. */
export function convert(amount: number, from: string, to: string, rates: Rates): number | null {
  if (from === to) return amount;
  const a = from === 'USD' ? 1 : rates.get(from);
  const b = to === 'USD' ? 1 : rates.get(to);
  if (!a || !b) return null;
  return (amount / a) * b;
}

/** One bottle of this holding today, in its cellar's currency; null when unknown. */
export function bottleWorth(row: InventoryRow, rates: Rates): number | null {
  if (row.market_value == null || !row.market_value_currency) return null;
  const to = row.cellar_currency ?? row.currency ?? row.market_value_currency;
  // A magnum uses CellarTracker's own magnum value when there is one.
  const own = row.bottle_size_ml === 1500 && row.market_value_1500 != null;
  const base = own ? Number(row.market_value_1500) : Number(row.market_value);
  const each = convert(base, row.market_value_currency, to, rates);
  if (each == null) return null;
  return own ? each : (each * row.bottle_size_ml) / 750;
}

/** "$45", "$1,450", "€38": whole units, since the value is an estimate. */
export function formatWorth(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(Math.round(amount));
  } catch {
    return `${Math.round(amount)} ${currency}`;
  }
}

export type SizeLine = {
  /** "Magnum", or null for the standard bottle. */
  size: string | null;
  /** "Paid $32" (several purchase prices joined), or null when unknown. */
  paid: string | null;
  /** "Est. Value $46", or null when there is no value yet. */
  value: string | null;
};

/**
 * One line per bottle size a cellar holds, standard bottle first, for the
 * wine page: what was paid and what one bottle of that size is worth today.
 */
export function sizeLines(rows: InventoryRow[], rates: Rates): SizeLine[] {
  const held = rows.filter((r) => r.quantity > 0 || r.quantity_on_order > 0);
  const sizes = [...new Set(held.map((r) => r.bottle_size_ml))].sort((a, b) =>
    a === 750 ? -1 : b === 750 ? 1 : a - b,
  );
  return sizes.map((ml) => {
    const same = held.filter((r) => r.bottle_size_ml === ml);
    const prices = [
      ...new Set(same.map((r) => formatPrice(r.unit_price, r.currency)).filter(Boolean)),
    ];
    const first = same[0];
    const each = bottleWorth(first, rates);
    const currency =
      first.cellar_currency ?? first.currency ?? first.market_value_currency ?? 'USD';
    return {
      size: ml === 750 ? null : first.bottle_size_label,
      paid: prices.length > 0 ? `Paid ${prices.join(', ')}` : null,
      value: each == null ? null : `Est. Value ${formatWorth(each, currency)}`,
    };
  });
}

export type CellarWorth = {
  /** Value of the bottles that have one, in `currency`. */
  worth: number;
  /** What was paid for the bottles that have a price, in `currency`. */
  paid: number;
  bottles: number;
  valued: number;
  currency: string;
};

/** Totals for the bottles in the cellar now (on-order bottles left out). */
export function cellarWorth(rows: InventoryRow[], rates: Rates, currency: string): CellarWorth {
  const out: CellarWorth = { worth: 0, paid: 0, bottles: 0, valued: 0, currency };
  for (const r of rows) {
    if (r.quantity <= 0) continue;
    out.bottles += r.quantity;
    const inCellar = bottleWorth(r, rates);
    const each =
      inCellar == null
        ? null
        : convert(inCellar, r.cellar_currency ?? r.currency ?? currency, currency, rates);
    if (each != null) {
      out.worth += each * r.quantity;
      out.valued += r.quantity;
    }
    if (r.unit_price != null) {
      const paid = convert(Number(r.unit_price), r.currency ?? currency, currency, rates);
      if (paid != null) out.paid += paid * r.quantity;
    }
  }
  return out;
}
