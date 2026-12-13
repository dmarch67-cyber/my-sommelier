import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { InventoryRow } from '../src/logic/cellar.ts';
import { bottleWorth, cellarWorth, convert, sizeLines } from '../src/logic/values.ts';

const rates = new Map([
  ['USD', 1],
  ['EUR', 0.9],
]);

function row(over: Partial<InventoryRow>): InventoryRow {
  return {
    holding_id: 'h',
    account_id: 'a',
    cellar_id: 'c',
    cellar_name: 'LA home',
    wine_id: 'w',
    wine_name: 'Alto Moncayo',
    producer: null,
    country: null,
    region: null,
    appellation: null,
    colour: 'red',
    vintage_id: 'v',
    vintage: 2009,
    drink_from: null,
    drink_to: null,
    bottle_size_ml: 750,
    bottle_size_label: '750ml',
    is_non_standard_size: false,
    quantity: 1,
    quantity_on_order: 0,
    unit_price: 32,
    currency: 'USD',
    market_value: 45,
    market_value_currency: 'USD',
    cellar_currency: 'USD',
    ...over,
  };
}

test('convert goes through dollars and gives null for an unknown currency', () => {
  assert.equal(convert(90, 'EUR', 'USD', rates), 100);
  assert.equal(convert(100, 'USD', 'EUR', rates), 90);
  assert.equal(convert(5, 'GBP', 'USD', rates), null);
  assert.equal(convert(5, 'GBP', 'GBP', rates), 5);
});

test('one line per bottle size on the wine page', () => {
  assert.deepEqual(sizeLines([row({})], rates), [
    { size: null, paid: 'Paid $32', value: 'Est. Value $45' },
  ]);
  assert.deepEqual(sizeLines([row({ market_value: null, unit_price: null })], rates), [
    { size: null, paid: null, value: null },
  ]);
  // Paris shows euros.
  assert.deepEqual(
    sizeLines(
      [row({ cellar_currency: 'EUR', currency: 'EUR', unit_price: 30, market_value: 100 })],
      rates,
    ),
    [{ size: null, paid: 'Paid €30', value: 'Est. Value €90' }],
  );
  // Bottles and magnums: two lines, standard bottle first; the magnum uses
  // CellarTracker's own magnum value, else twice the bottle.
  const both = [
    row({
      bottle_size_ml: 1500,
      bottle_size_label: 'Magnum',
      unit_price: 90,
      market_value_1500: 110,
    }),
    row({ holding_id: 'h2' }),
  ];
  assert.deepEqual(sizeLines(both, rates), [
    { size: null, paid: 'Paid $32', value: 'Est. Value $45' },
    { size: 'Magnum', paid: 'Paid $90', value: 'Est. Value $110' },
  ]);
  assert.equal(
    sizeLines([row({ bottle_size_ml: 1500, bottle_size_label: 'Magnum' })], rates)[0].value,
    'Est. Value $90',
  );
});

test('bottle worth scales by size', () => {
  assert.equal(bottleWorth(row({ bottle_size_ml: 1500 }), rates), 90);
});

test('cellar totals skip on-order bottles and count what has a value', () => {
  const t = cellarWorth(
    [
      row({ quantity: 2 }),
      row({ quantity: 1, market_value: null, unit_price: 50 }),
      row({ quantity: 0, quantity_on_order: 6 }),
    ],
    rates,
    'USD',
  );
  assert.deepEqual(t, { worth: 90, paid: 114, bottles: 3, valued: 2, currency: 'USD' });
});
