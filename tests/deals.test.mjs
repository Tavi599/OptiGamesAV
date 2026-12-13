import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dealGenres, relevance, recCandidates, dealCandidates, dealRow, sortDeals, filterDeals, fmtUah, priceAtCut, needPrices, needLows, sanitizeDealsCache, HOUR } from '../js/deals.js';

const e = (appId, extra = {}) => ({ id: `steam:${appId}`, title: `Game ${appId}`, steamAppId: appId, status: 'planned', family: false, ...extra });
const DAY = 24 * HOUR;

test('relevance: new games count fully, old ones less, popular old ones a bit more', () => {
  const now = Date.UTC(2026, 11, 12);
  const yearsAgo = y => now - y * 365.25 * DAY;
  assert.equal(relevance(yearsAgo(1), 10, now), 1);
  assert.ok(relevance(yearsAgo(8), 10, now) < relevance(yearsAgo(4), 10, now));
  assert.ok(relevance(yearsAgo(8), 100000, now) > relevance(yearsAgo(8), 10, now));
  assert.equal(relevance(yearsAgo(30), 0, now), 0.35);
  assert.equal(relevance(0, 0, now), 0.6);
});

test('recCandidates: taste match weighted by how current the game is', () => {
  const now = Date.UTC(2026, 11, 12);
  const loved = { id: 'steam:1', title: 'Loved', steamAppId: 1, score: 10, favorite: true, steam: { tagIds: [1742, 122] } };
  const item = (appId, released) => ({ appId, name: `G${appId}`, tagIds: [1742, 122], reviewPercent: 90, reviewCount: 5000, released });
  const items = { 2: item(2, now - 10 * 365 * DAY), 3: item(3, now - 100 * DAY), 4: item(4, now - DAY) };
  const r = recCandidates(items, [loved], { now, hidden: id => id === 4 });
  assert.deepEqual(r.map(x => x.appId), [3, 2]);
  assert.deepEqual(r[0].because, ['Loved']);
  assert.ok(r[0].fit > r[1].fit);
});

test('dealCandidates: wishlist + recommendations, one per app, owned and excluded skipped', () => {
  const entries = [e(2, { family: true })];
  const c = dealCandidates({
    entries, ownedIds: new Set([5]),
    wishlist: [{ appId: 2 }, { appId: 4 }, { appId: 5 }, { appId: 4 }, { appId: 7 }],
    recs: [{ appId: 4, title: 'Four', fit: 0.5, because: ['X'] }, { appId: 8, title: 'Eight', fit: 0.3, because: [] }, { appId: 5, fit: 1 }],
    exclude: id => id === 7,
  });
  assert.deepEqual(c.map(x => x.appId).sort(), [2, 4, 8]);
  assert.equal(c.find(x => x.appId === 2).entryId, 'steam:2');
  const four = c.find(x => x.appId === 4);
  assert.equal(four.wishlist && four.rec, true);
  assert.equal(four.fit, 0.5);
  assert.equal(c.find(x => x.appId === 8).wishlist, false);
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
  const rv = dealRow({ ...cand, reviewPercent: 60, reviewCount: 5 }, { ...price, reviewPercent: 91, reviewCount: 2000, reviewScore: 8 }, null);
  assert.deepEqual([rv.reviewPercent, rv.reviewCount, rv.reviewScore], [91, 2000, 8]);
  assert.equal(dealRow({ ...cand, reviewPercent: 60, reviewCount: 5 }, price, null).reviewPercent, 60);
  assert.equal(dealRow({ ...cand, uaOfficial: true }, price, null).uaOfficial, true);
  assert.equal(dealRow(cand, { ...price, uaOfficial: true, uaAudio: true }, null).uaAudio, true);
});

test('sort and filter', () => {
  const rows = [
    { title: 'A', pct: 50, final: 100, ends: 0, record: '', wishlist: true, rec: false, fit: 0 },
    { title: 'B', pct: 30, final: 50, ends: 20, record: 'y2', wishlist: false, rec: true, fit: 0.2 },
    { title: 'C', pct: 70, final: 300, ends: 10, record: 'm6', wishlist: true, rec: true, fit: 0.4 },
  ];
  assert.deepEqual(sortDeals(rows, 'record').map(r => r.title), ['B', 'C', 'A']);
  assert.deepEqual(sortDeals(rows, 'cut').map(r => r.title), ['C', 'A', 'B']);
  assert.deepEqual(sortDeals(rows, 'price').map(r => r.title), ['B', 'A', 'C']);
  assert.deepEqual(sortDeals(rows, 'ends').map(r => r.title), ['C', 'B', 'A']);
  assert.deepEqual(filterDeals(rows, { show: 'records' }).map(r => r.title), ['B', 'C']);
  assert.deepEqual(filterDeals(rows, { from: 'wishlist' }).map(r => r.title), ['A', 'C']);
  assert.deepEqual(filterDeals(rows, { from: 'recs' }).map(r => r.title), ['B', 'C']);
  assert.deepEqual(sortDeals(rows, 'fit').map(r => r.title), ['C', 'B', 'A']);
  rows[0].genres = ['rpg']; rows[1].genres = ['rpg', 'horror']; rows[2].genres = ['horror'];
  assert.deepEqual(filterDeals(rows, { minCut: 50 }).map(r => r.title), ['A', 'C']);
  assert.deepEqual(filterDeals(rows, { genre: 'horror', minCut: 20 }).map(r => r.title), ['B', 'C']);
  rows[0].reviewPercent = 95; rows[1].reviewPercent = 72; rows[2].reviewPercent = 81; rows[2].reviewCount = 10;
  assert.deepEqual(sortDeals(rows, 'review').map(r => r.title), ['A', 'C', 'B']);
  assert.deepEqual(filterDeals(rows, { minReview: 80 }).map(r => r.title), ['A', 'C']);
  assert.deepEqual(filterDeals(rows, { minReview: 0 }).length, 3);
  rows[0].uaOfficial = true; rows[1].uaOfficial = true; rows[1].uaAudio = true;
  assert.deepEqual(filterDeals(rows, { ua: 'ua' }).map(r => r.title), ['A', 'B']);
  assert.deepEqual(filterDeals(rows, { ua: 'audio' }).map(r => r.title), ['B']);
  assert.deepEqual(dealGenres(rows), [{ genre: 'horror', count: 2 }, { genre: 'rpg', count: 2 }]);
});

test('money and cache helpers', () => {
  assert.equal(priceAtCut(53000, 80), 10600);
  assert.match(fmtUah(31800, 'uk'), /^318 ₴$/);
  assert.match(fmtUah(31850, 'en'), /^318\.50 ₴$/);
  const now = 10 * DAY;
  const cache = { 1: { at: now - 10 }, 2: { at: now - 2 * HOUR } };
  assert.deepEqual(needPrices([{ appId: 1 }, { appId: 2 }, { appId: 3 }], cache, now), [2, 3]);
  assert.deepEqual(needLows([1, 2, 3], cache, now), [3]);
  // A fresh price from before Steam tags came with it is asked again.
  assert.deepEqual(needPrices([{ appId: 1 }, { appId: 4 }, { appId: 5 }], { ...cache, 4: { at: now, p: { final: 1 } }, 5: { at: now, p: { final: 1, tagIds: [] } } }, now), [4]);
  const clean = sanitizeDealsCache({ prices: { 1: { at: now - 8 * DAY }, 2: { at: now - DAY } },
    wishlist: { steamId: 'bad', at: now, games: [] } }, now);
  assert.deepEqual(Object.keys(clean.prices), ['2']);
  assert.equal(clean.wishlist, null);
  assert.deepEqual(sanitizeDealsCache(null), { prices: {}, lows: {}, wishlist: null, sale: null, lowsPause: 0 });
  const sale = sanitizeDealsCache({ sale: { at: now, sets: '1.2', items: { 1: {} } } }, now).sale;
  assert.deepEqual([sale.sets, sale.pages, sale.end], ['1.2', 1, false]);
  assert.equal(sanitizeDealsCache({ sale: { at: now, sets: '1', items: {}, pages: 3, end: true } }, now).sale.pages, 3);
});

test('deal picks: one taste pick with a wishlist part; gems; reasons', async () => {
  const { dealTaste, pickDeals, dealReason } = await import('../js/deals.js');
  const row = (appId, title, tagIds, extra = {}) => ({ appId, title, tagIds, genres: [], reviewPercent: 90, reviewCount: 1000, pct: 50, final: 100, original: 200, record: '', ...extra });
  const wish = [
    { appId: 1, title: 'Wish A', tagIds: [1662, 50] },
    { appId: 2, title: 'Wish B', tagIds: [1662, 51] },
    { appId: 3, title: 'Wish C', tagIds: [1662, 52] },
  ];
  // Library: favourites of another kind (tag 3000).
  const lib = [1, 2, 3].map(i => ({ id: `steam:${100 + i}`, title: `Fav${i}`, source: 'steam', favorite: true, steam: { tagIds: [3000, 3001] } }));
  const rows = [row(10, 'Close to wishlist', [1662, 50]), row(11, 'Close to favs', [3000, 3001]), row(12, 'Far', [9999]),
    row(13, 'Other', [8888]), row(14, 'Other2', [7777])];
  // Only the wishlist part on.
  const onlyWish = dealTaste('taste', lib, wish, { tasteOff: ['like', 'genres', 'recent', 'reviews', 'dislike'] });
  assert.deepEqual(pickDeals(rows, 'taste', onlyWish, 0).map(r => r.title), ['Close to wishlist']);
  const why = dealReason(rows[0], 'taste', onlyWish);
  assert.ok(why.match > 0);
  assert.deepEqual(why.like, ['Wish A', 'Wish B']);
  assert.ok(why.genres.includes('survival'));
  // Wishlist part off: the library taste.
  const noWish = dealTaste('taste', lib, wish, { tasteOff: ['wish', 'reviews'] });
  assert.deepEqual(pickDeals(rows, 'taste', noWish, 0).map(r => r.title), ['Close to favs']);
  // Both: each lifts its own games; "show more" widens.
  const both = dealTaste('taste', lib, wish);
  assert.ok(both.match(rows[0]) > 0 && both.match(rows[1]) > 0);
  assert.ok(pickDeals(rows, 'taste', both, 4).length >= 2);
  // Gems: 85%+ and 50–3000 reviews; they also say what they are like.
  assert.deepEqual(pickDeals([row(20, 'Gem', [1], { reviewPercent: 90, reviewCount: 800 }), row(21, 'Big', [1], { reviewCount: 50000 })], 'gems', null, 0).map(r => r.title), ['Gem']);
  assert.equal(dealReason(rows[1], 'gems', dealTaste('gems', lib, [])).like[0], 'Fav1');
});
