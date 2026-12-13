import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { parsePrices, parseWishlist, parseItadLookup, lowsFromHistory, itadHistoryUrl, pricesUrl } from '../worker/deals-core.mjs';
import worker from '../worker/index.mjs';
import { discoverUrl } from '../worker/steam-core.mjs';

const DAY = 24 * 3600 * 1000;
// Recorded from IStoreBrowseService/GetItems, country_code UA (2026-12-12), trimmed.
const getItems = { response: { store_items: [
  { item_type: 0, id: 108600, success: 1, appid: 108600, name: 'Project Zomboid', tags: [{ tagid: 1662, weight: 900 }, { tagid: 1667, weight: 500 }],
    reviews: { summary_filtered: { review_count: 312345, percent_positive: 93, review_score: 8 } },
    supported_languages: [{ elanguage: 26, supported: true, full_audio: false, subtitles: true }],
    best_purchase_option: { packageid: 34371, final_price_in_cents: '31800', original_price_in_cents: '53000',
      formatted_final_price: '318,00₴', discount_pct: 40, active_discounts: [{ discount_amount: '21200', discount_end_date: 1797271200 }] } },
  { item_type: 0, id: 620, success: 1, appid: 620, name: 'Portal 2',
    best_purchase_option: { packageid: 7877, final_price_in_cents: '24000', formatted_final_price: '240,00₴' } },
  { item_type: 0, id: 1, success: 1, appid: 1, name: 'Free', best_purchase_option: { final_price_in_cents: '0' } },
  { id: 2, success: 2 },
] } };

test('parsePrices: kopecks, discount, end date; free/unknown → null', () => {
  const p = parsePrices(getItems);
  assert.deepEqual(p[108600], { name: 'Project Zomboid', final: 31800, original: 53000, pct: 40, ends: 1797271200000, cover: '', header: '', genres: ['survival', 'horror'], tagIds: [1662, 1667],
    reviewPercent: 93, reviewCount: 312345, reviewScore: 8, uaOfficial: true, uaAudio: false });
  assert.deepEqual(p[620], { name: 'Portal 2', final: 24000, original: 24000, pct: 0, ends: 0, cover: '', header: '', genres: [], tagIds: [], reviewPercent: 0, reviewCount: 0, reviewScore: 0, uaOfficial: false, uaAudio: false });
  assert.equal(p[1], null);
  assert.equal(p[2], null);
  assert.equal(parsePrices({}), null);
  assert.match(decodeURIComponent(pricesUrl([620])), /"country_code":"UA"/);
  assert.match(decodeURIComponent(pricesUrl([620])), /"include_reviews":true/);
  assert.match(decodeURIComponent(discoverUrl([1742], { sale: true })), /"price_filters":\{"min_discount_percent":1\}/);
  assert.doesNotMatch(decodeURIComponent(discoverUrl([1742])), /price_filters/);
  assert.match(decodeURIComponent(discoverUrl([1742], { sale: true, page: 2 })), /"start":200,"count":100/);
  assert.match(decodeURIComponent(discoverUrl([1742], { page: 2 })), /"start":0,/);
});

test('parseWishlist and ITAD lookup', () => {
  assert.deepEqual(parseWishlist({ response: { items: [{ appid: 47780, priority: 0, date_added: 2 }, { appid: 'x' }] } }), [{ appId: 47780, added: 2000 }]);
  assert.deepEqual(parseWishlist({ response: {} }), []);
  assert.equal(parseWishlist(null), null);
  assert.deepEqual(parseItadLookup({ found: true, game: { id: 'uuid-1', slug: 'portal-2' } }), { id: 'uuid-1', slug: 'portal-2' });
  assert.equal(parseItadLookup({ found: false }), null);
  assert.match(itadHistoryUrl('k', 'uuid-1', 0), /country=UA&shops=61&since=1970-01-01T00%3A00%3A00Z/);
});

test('lowsFromHistory: biggest cut per window', () => {
  const now = Date.UTC(2026, 11, 12);
  const at = days => new Date(now - days * DAY).toISOString();
  const h = [
    { timestamp: at(10), deal: { cut: 40 } },
    { timestamp: at(100), deal: { cut: 60 } },
    { timestamp: at(150), deal: { cut: 0 } },
    { timestamp: at(400), deal: { cut: 80 } },
    { timestamp: at(900), deal: { cut: 90 } },
  ];
  const l = lowsFromHistory(h, now);
  assert.deepEqual(l.m6, { cut: 60, at: now - 100 * DAY });
  assert.deepEqual(l.y2, { cut: 80, at: now - 400 * DAY });
  assert.deepEqual(lowsFromHistory([], now), { m6: null, y2: null });
});

// The handler with Steam, IsThereAnyDeal and the edge cache faked.
let calls;
beforeEach(() => {
  calls = [];
  const store = new Map();
  globalThis.caches = { default: {
    match: async req => { calls.push('cache'); return store.has(req.url) ? new Response(store.get(req.url)) : undefined; },
    put: async (req, res) => { calls.push('cache'); store.set(req.url, await res.text()); },
  } };
  globalThis.fetch = async (url, init) => {
    calls.push(String(url));
    if (url.includes('GetItems')) return Response.json(getItems);
    if (url.includes('GetWishlist')) return Response.json({ response: { items: [{ appid: 108600, date_added: 1 }] } });
    if (url.includes('/lookup/id/shop/61/v1')) return Response.json(Object.fromEntries(JSON.parse(init.body).map(k => [k, k === 'app/108600' ? 'uuid-zomboid' : null])));
    if (url.includes('/games/history/v2')) return Response.json([{ timestamp: new Date(Date.now() - 30 * DAY).toISOString(), deal: { cut: 50 } }]);
    return new Response('no', { status: 500 });
  };
});
const env = { STEAM_KEY: 'k', ITAD_KEY: 'i', ALLOWED_ORIGINS: 'https://tavi599.github.io' };
const get = (path, e = env) => worker.fetch(new Request('https://proxy.example' + path, { headers: { origin: 'https://tavi599.github.io' } }), e);

test('handler: /prices, /wishlist, /lows with a fixed number of subrequests', async () => {
  const p = await (await get('/prices?ids=108600,620,999')).json();
  assert.equal(p.prices[108600].pct, 40);
  assert.equal(p.prices[999], null);
  const w = await (await get('/wishlist?steamid=76561198297845645')).json();
  assert.deepEqual(w.games, [{ appId: 108600, added: 1000 }]);
  assert.equal((await get('/wishlist?steamid=abc')).status, 400);
  calls = [];
  const l = await (await get('/lows?ids=108600,620')).json();
  assert.equal(l.lows[108600].m6.cut, 50);
  assert.deepEqual(l.lows[620], { m6: null, y2: null });
  assert.equal(calls.length, 4);   // cache, bulk lookup, one history, cache
  calls = [];
  await get('/lows?ids=620,108600');
  assert.deepEqual(calls, ['cache']);
});

test('handler: /lows without the ITAD key', async () => {
  const res = await get('/lows?ids=620', { ...env, ITAD_KEY: '' });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, 'no_itad_key');
});

test('handler: a wrong ITAD key is reported as itad_bad_key, the key is trimmed', async () => {
  let seen = '';
  globalThis.fetch = async url => { seen = String(url); return Response.json({ status_code: 403 }, { status: 403 }); };
  const res = await get('/lows?ids=620', { ...env, ITAD_KEY: ' abc\n' });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, 'itad_bad_key');
  assert.match(seen, /key=abc(&|$)/);
});
