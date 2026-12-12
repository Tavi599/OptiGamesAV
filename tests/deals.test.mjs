import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wantsToBuy, dealCandidates, dealRow, sortDeals, filterDeals, fmtUah, priceAtCut, needPrices, needLows, sanitizeDealsCache, HOUR } from '../js/deals.js';

const e = (appId, extra = {}) => ({ id: `steam:${appId}`, title: `Game ${appId}`, steamAppId: appId, status: 'planned', family: false, ...extra });
const DAY = 24 * HOUR;

test('wantsToBuy: not owned and not dropped; without a profile planned/considering/family', () => {
  const owned = new Set([1]);
  assert.equal(wantsToBuy(e(1), owned), false);
  assert.equal(wantsToBuy(e(2), owned), true);
  assert.equal(wantsToBuy(e(2, { status: 'dropped' }), owned), false);
  assert.equal(wantsToBuy(e(3, { status: 'playing' }), null), false);
  assert.equal(wantsToBuy(e(3, { status: 'considering' }), null), true);
  assert.equal(wantsToBuy(e(3, { status: 'playing', family: true }), null), true);
  assert.equal(wantsToBuy({ id: 'custom:abcd', title: 'x', steamAppId: null }, null), false);
});

test('dealCandidates: wishlist + unowned library, one per app, owned and excluded skipped', () => {
  const entries = [e(1), e(2, { family: true }), e(3), { id: 'steam:9', deleted: true }];
  const c = dealCandidates({
    entries, ownedIds: new Set([1, 5]),
    wishlist: [{ appId: 2 }, { appId: 4 }, { appId: 5 }, { appId: 4 }, { appId: 7 }],
    exclude: id => id === 7,
  });
  assert.deepEqual(c.map(x => x.appId).sort(), [2, 3, 4]);
  const two = c.find(x => x.appId === 2);
  assert.equal(two.wishlist && two.library, true);
  assert.equal(two.entryId, 'steam:2');
  const four = c.find(x => x.appId === 4);
  assert.equal(four.library, false);
  assert.equal(four.entryId, null);
});

test('dealRow: records against 6 months / 2 years, price at past cut', () => {
  const cand = { appId: 10, entryId: null, title: '', wishlist: true, library: false };
  const price = { name: 'Ten', final: 31800, original: 53000, pct: 40, ends: 5 };
  assert.equal(dealRow(cand, { ...price, pct: 0, final: 53000 }, null), null);
  assert.equal(dealRow(cand, null, null), null);
  const noHistory = dealRow(cand, price, null);
  assert.equal(noHistory.title, 'Ten');
  assert.equal(noHistory.record, '');
  assert.equal(noHistory.lowsKnown, false);
  const r = dealRow(cand, price, { slug: 'ten', lows: { m6: { cut: 40, at: 1 }, y2: { cut: 75, at: 2 } } });
  assert.equal(r.record, 'm6');
  assert.equal(r.y2.price, 13300);
  const best = dealRow(cand, price, { slug: 'ten', lows: { m6: null, y2: { cut: 30, at: 2 } } });
  assert.equal(best.record, 'y2');
  const none = dealRow(cand, price, { lows: { m6: { cut: 50, at: 1 }, y2: { cut: 50, at: 1 } } });
  assert.equal(none.record, '');
});

test('sort and filter', () => {
  const rows = [
    { title: 'A', pct: 50, final: 100, ends: 0, record: '', wishlist: true, library: false },
    { title: 'B', pct: 30, final: 50, ends: 20, record: 'y2', wishlist: false, library: true },
    { title: 'C', pct: 70, final: 300, ends: 10, record: 'm6', wishlist: true, library: true },
  ];
  assert.deepEqual(sortDeals(rows, 'record').map(r => r.title), ['B', 'C', 'A']);
  assert.deepEqual(sortDeals(rows, 'cut').map(r => r.title), ['C', 'A', 'B']);
  assert.deepEqual(sortDeals(rows, 'price').map(r => r.title), ['B', 'A', 'C']);
  assert.deepEqual(sortDeals(rows, 'ends').map(r => r.title), ['C', 'B', 'A']);
  assert.deepEqual(filterDeals(rows, { show: 'records' }).map(r => r.title), ['B', 'C']);
  assert.deepEqual(filterDeals(rows, { from: 'wishlist' }).map(r => r.title), ['A', 'C']);
  assert.deepEqual(filterDeals(rows, { from: 'library' }).map(r => r.title), ['B', 'C']);
});

test('money and cache helpers', () => {
  assert.equal(priceAtCut(53000, 80), 10600);
  assert.match(fmtUah(31800, 'uk'), /^318 ₴$/);
  assert.match(fmtUah(31850, 'en'), /^318\.50 ₴$/);
  const now = 10 * DAY;
  const cache = { 1: { at: now - 10 }, 2: { at: now - 2 * HOUR } };
  assert.deepEqual(needPrices([{ appId: 1 }, { appId: 2 }, { appId: 3 }], cache, now), [2, 3]);
  assert.deepEqual(needLows([1, 2, 3], cache, now), [3]);
  const clean = sanitizeDealsCache({ prices: { 1: { at: now - 8 * DAY }, 2: { at: now - DAY } },
    wishlist: { steamId: 'bad', at: now, games: [] } }, now);
  assert.deepEqual(Object.keys(clean.prices), ['2']);
  assert.equal(clean.wishlist, null);
  assert.deepEqual(sanitizeDealsCache(null), { prices: {}, lows: {}, wishlist: null });
});
