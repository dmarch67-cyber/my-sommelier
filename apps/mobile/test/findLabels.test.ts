import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  assign,
  cleanPages,
  imageCandidates,
  isBlocked,
  nameWords,
  newVintageWine,
  robotsAllows,
  sniff,
} from '../../../supabase/functions/find-labels/prompt.ts';

const wine = {
  id: 'w1',
  name: 'Elio Grasso Barolo Gavarini Vigna Chiniera',
  producer: 'Elio Grasso',
  country: 'Italy',
  region: 'Piedmont',
  appellation: null,
  colour: 'red',
  vintages: [{ id: 'v16', year: 2016 }],
};

test('never takes pages from blocked sites', () => {
  assert.equal(isBlocked('https://www.cellartracker.com/wine.asp?iWine=1'), true);
  assert.equal(isBlocked('https://app.vinous.com/x'), true);
  assert.equal(isBlocked('https://www.wine.com/product/x'), true);
  assert.equal(isBlocked('https://www.elioGrasso.it/barolo'), false);
  assert.deepEqual(
    cleanPages({
      pages: [
        { url: 'https://www.vivino.com/x', kind: 'shop' },
        { url: 'https://eliograsso.it/chiniera', kind: 'producer', year: null },
        { url: 'https://eliograsso.it/chiniera', kind: 'producer', year: 2016 },
        { url: 'ftp://x', kind: 'other' },
      ],
    }),
    [{ url: 'https://eliograsso.it/chiniera', kind: 'producer', year: null }],
  );
});

test('finds bottle pictures on a page and skips logos', () => {
  const html = `
    <meta property="og:image" content="https://x.com/img/chiniera.jpg">
    <script type="application/ld+json">{"@type":"Product","image":["https:\\/\\/x.com\\/p\\/1.png"]}</script>
    <img src="/logo.png" alt="Elio Grasso">
    <img src="/media/gavarini-chiniera-bottle.webp" alt="Gavarini Chiniera">
    <img srcset="/a-300.jpg 300w, /a-900.jpg 900w" alt="Barolo Gavarini bottle">
    <img src="/footer/map.jpg" alt="Map">`;
  const got = imageCandidates(html, 'https://x.com/wines/chiniera', nameWords(wine));
  assert.deepEqual(got, [
    'https://x.com/p/1.png',
    'https://x.com/img/chiniera.jpg',
    'https://x.com/media/gavarini-chiniera-bottle.webp',
    'https://x.com/a-900.jpg',
  ]);
});

test('reads robots.txt for all robots', () => {
  const robots = 'User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /cart\nAllow: /';
  assert.equal(robotsAllows(robots, '/wines/x'), true);
  assert.equal(robotsAllows(robots, '/cart/1'), false);
  assert.equal(robotsAllows('User-agent: *\nDisallow: /', '/a'), false);
  assert.equal(
    robotsAllows('User-agent: *\nDisallow: /shop/\nAllow: /shop/wine', '/shop/wine-1'),
    true,
  );
});

test('gives each vintage the label showing its own year, close-ups first', () => {
  const seen = (
    number: number,
    year: number | null,
    view: 'label' | 'bottle' | 'other',
    matches = true,
    clear = true,
    name_read = true,
  ) => ({ number, shows: '', matches, year, view, clear, name_read });
  const vintages = [
    { id: 'v18', year: 2018 },
    { id: 'v19', year: 2019 },
    { id: 'v20', year: 2020 },
  ];
  const look = {
    pictures: [
      seen(1, 2018, 'bottle'),
      seen(2, 2018, 'label'),
      seen(3, 2019, 'bottle'),
      seen(4, 2020, 'label', false), // a different wine
      seen(5, 2020, 'label', true, false), // too blurry
      seen(6, 2021, 'label'),
      seen(7, null, 'other'),
      seen(8, 2022, 'label', true, true, false), // name not readable
    ],
  };
  const { byVintage, wine } = assign(look, 8, vintages);
  assert.deepEqual(Object.fromEntries(byVintage), { v18: 2, v19: 3 });
  assert.equal(wine, 6); // newest clear close-up stands in for 2020
  assert.deepEqual(assign({ pictures: [seen(1, 2018, 'other')] }, 1, vintages).wine, null);
  assert.equal(assign(null, 0, vintages).byVintage.size, 0);
  assert.equal(assign({ pictures: [seen(9, 2018, 'label')] }, 2, vintages).wine, null);
  // A whole bottle with its year readable can stand in when there is no close-up.
  const bottleOnly = assign({ pictures: [seen(1, 2019, 'bottle')] }, 1, vintages);
  assert.deepEqual(Object.fromEntries(bottleOnly.byVintage), { v19: 1 });
  assert.equal(bottleOnly.wine, 1);
  // A real label with no year on it (many never show one) can stand in,
  // after any picture with a readable year.
  assert.equal(assign({ pictures: [seen(1, null, 'bottle')] }, 1, vintages).wine, 1);
  assert.equal(
    assign({ pictures: [seen(1, null, 'label'), seen(2, 2015, 'bottle')] }, 2, vintages).wine,
    2,
  );
  // A shop's made-up placeholder label never does.
  const fake = { ...seen(1, null, 'bottle'), placeholder: true };
  assert.equal(assign({ pictures: [fake] }, 1, vintages).wine, null);
});

test('uses an art-only label only when another website shows the same label', () => {
  const art = (number: number, year: number | null, same_as: number[]) => ({
    number,
    shows: '',
    matches: true,
    year,
    view: 'bottle' as const,
    clear: true,
    name_read: false,
    placeholder: false,
    same_as,
  });
  const vintages = [{ id: 'v23', year: 2023 }];
  const look = { pictures: [art(1, 2023, [2]), art(2, null, [])] };
  // Same website twice: not enough.
  assert.equal(assign(look, 2, vintages, ['shop-a.com', 'shop-a.com']).wine, null);
  // Two websites agree: used, and the 2023 label goes on the 2023 vintage.
  const two = assign(look, 2, vintages, ['shop-a.com', 'shop-b.com']);
  assert.deepEqual(Object.fromEntries(two.byVintage), { v23: 1 });
  assert.equal(two.wine, 1);
  // Without websites given, art-only labels are never used.
  assert.equal(assign(look, 2, vintages).wine, null);
});

test('recognises picture formats from their bytes', () => {
  assert.equal(sniff(new Uint8Array([0xff, 0xd8, 0xff])), 'image/jpeg');
  assert.equal(sniff(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), 'image/png');
  assert.equal(sniff(new TextEncoder().encode('<svg')), null);
});

test('looks again at a wine only for a vintage added after its last look', () => {
  const now = Date.parse('2026-12-01T12:00:00Z');
  const held = [{ quantity: 2, quantity_on_order: 0 }];
  const row = (over: Record<string, unknown> = {}, wine: Record<string, unknown> = {}) => ({
    created_at: '2026-12-01T10:00:00Z',
    label_path: null,
    holdings: held,
    ...over,
    wine: {
      id: 'w1',
      label_searched_at: '2026-11-25T03:00:00Z',
      label_search_result: 'found',
      ...wine,
    },
  });
  assert.equal(newVintageWine([row()], now), 'w1');
  // Already has a picture, no longer held, or added before the last look.
  assert.equal(newVintageWine([row({ label_path: 'a/b.jpg' })], now), null);
  assert.equal(
    newVintageWine([row({ holdings: [{ quantity: 0, quantity_on_order: 0 }] })], now),
    null,
  );
  assert.equal(newVintageWine([row({}, { label_searched_at: '2026-12-01T11:00:00Z' })], now), null);
  // Never looked at: that's claim_label_search's job.
  assert.equal(newVintageWine([row({}, { label_searched_at: null })], now), null);
  // A look under way (stamped 5 minutes ago, no result yet) is left alone...
  const busy = { label_searched_at: '2026-12-01T09:55:00Z', label_search_result: null };
  assert.equal(newVintageWine([row({}, busy)], Date.parse('2026-12-01T10:00:00Z')), null);
  // ...but one stuck for over 15 minutes is tried again.
  assert.equal(newVintageWine([row({}, busy)], now), 'w1');
});
