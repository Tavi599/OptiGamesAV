// Deals runner: asks the proxy for the Steam wishlist, Ukrainian store prices
// and discount history, keeps them in the device cache (store.dealsCache) and
// tells the Deals page when something arrives. Pure rules are in deals.js.
import { getJson, proxyReady, discoverSale } from './steam.js';
import { store } from './store.js';
import { slimSaleItems, dealCandidates, recCandidates, needPrices, needLows, fresh, WISHLIST_TTL, SALE_TTL, RECS_IN_DEALS } from './deals.js';
import { tasteWeights, seedSets, setsParam } from './recs.js';

// Taste tag sets, as on the Recommendations page (pages.js).
const recsParam = () => setsParam(seedSets(tasteWeights(store.list())));

const PRICE_BATCH = 100;
// At most this many history lookups per refresh; the rest come next time.
const LOWS_PER_RUN = 60;

// state: { busy (search and prices), error ('' | code), itad ('' | 'no_key' | 'bad_key' | 'rate' | 'error'), at,
//   lows: { done, total } while records load in the background, else null }
export const dealsState = { busy: false, error: '', itad: '', at: 0, lows: null };
const listeners = new Set();
export const onDeals = fn => listeners.add(fn);
const notify = () => listeners.forEach(fn => fn(dealsState));

const ownedIds = () => (Array.isArray(store.settings.steamOwned) ? new Set(store.settings.steamOwned) : null);
// Ignore list and "russian developers" (ru.js, by setting).
const exclude = appId => store.hiddenFromOffers(appId);

// Candidates are recomputed only when something they depend on changes:
// ranking a few thousand store items on every redraw froze the page.
let memo = { key: '', value: [] };
const memoKey = () => {
  const c = store.dealsCache();
  const all = store.all();
  let upd = 0;
  for (const e of all) upd += (e.updated || 0) % 1000003;
  return [c.sale?.at, c.sale?.pages, Object.keys(c.sale?.items || {}).length, c.wishlist?.at, c.wishlist?.games?.length,
    store.recsCache()?.at, all.length, upd, store.settings.steamId, (store.settings.steamOwned || []).length,
    JSON.stringify(store.settings.ignored || {}).length, store.settings.hideRu, store.ruIndex?.()?.at].join('|');
};
export function candidates() {
  const key = memoKey();
  if (memo.key !== key) memo = { key, value: computeCandidates() };
  return memo.value;
}
function computeCandidates() {
  const w = store.dealsCache().wishlist;
  const steamId = store.settings.steamId || '';
  return dealCandidates({
    entries: store.list(),
    ownedIds: ownedIds(),
    wishlist: w && w.steamId === steamId ? w.games : [],
    // Games on sale that fit the taste; before the first answer, the Recommendations page's candidates.
    recs: recCandidates(store.dealsCache().sale?.items || store.recsCache()?.items || {}, store.all(),
      { hidden: exclude, limit: RECS_IN_DEALS * (store.dealsCache().sale?.pages || 1) }),
    exclude,
  });
}

// "Search further": the next page of games on sale for every taste tag set,
// added to the candidates; then prices and records as usual.
export const SALE_MAX_PAGES = 20;
export async function moreDeals() {
  const cache = store.dealsCache();
  const sale = cache.sale;
  if (!sale || sale.end || dealsState.busy || running || sale.pages >= SALE_MAX_PAGES) return;
  dealsState.busy = true; dealsState.error = ''; notify();
  let added = 0;
  try {
    const items = slimSaleItems(await discoverSale(sale.sets, sale.pages));
    const next = { ...sale.items };
    for (const [id, it] of Object.entries(items)) if (!next[id]) { next[id] = it; added++; }
    store.setDealsCache({ ...store.dealsCache(), sale: { ...sale, items: next, pages: sale.pages + 1, end: !added } });
    notify();
    await loadPrices(Date.now());
  } catch (e) {
    dealsState.error = e.code || 'other';
  }
  dealsState.busy = false;
  notify();
  loadLows();
  return added;
}

// Today's prices for candidates that have none (or an old one).
async function loadPrices(now, force = false) {
  let cache = store.dealsCache();
  const cands = candidates();
  const ids = force ? cands.map(c => c.appId) : needPrices(cands, cache.prices, now);
  for (let i = 0; i < ids.length; i += PRICE_BATCH) {
    const part = ids.slice(i, i + PRICE_BATCH);
    const { prices } = await getJson(`/prices?ids=${part.join(',')}`);
    cache = store.dealsCache();
    const next = { ...cache.prices };
    for (const id of part) next[id] = { at: now, p: prices?.[id] || null };
    store.setDealsCache({ ...cache, prices: next });
    notify();
  }
}

let running = null;
export function refreshDeals({ force = false } = {}) {
  if (!proxyReady()) { dealsState.error = 'no_proxy'; notify(); return Promise.resolve(); }
  if (running) return running;
  dealsState.busy = true; dealsState.error = ''; notify();
  running = (async () => {
    const now = Date.now();
    let cache = store.dealsCache();
    try {
      // 1. Steam wishlist (public profiles).
      const steamId = store.settings.steamId || '';
      if (steamId && (force || cache.wishlist?.steamId !== steamId || !fresh(cache.wishlist?.at, WISHLIST_TTL, now))) {
        try {
          const { games } = await getJson(`/wishlist?steamid=${steamId}`);
          cache = { ...cache, wishlist: { steamId, at: now, games: Array.isArray(games) ? games : [] } };
          store.setDealsCache(cache);
        } catch { /* keep the old wishlist; library games still work */ }
      }
      // 2. Games on sale now that fit the taste.
      const param = recsParam();
      const sale = cache.sale;
      if (param && (force || !sale || sale.sets !== param || !fresh(sale.at, SALE_TTL, now))) {
        try {
          cache = { ...cache, sale: { at: now, sets: param, items: slimSaleItems(await discoverSale(param)), pages: 1, end: false } };
          store.setDealsCache(cache);
        } catch { /* keep the old candidates; the wishlist still works */ }
      }
      // 3. Today's prices.
      await loadPrices(now, force);
      dealsState.at = Date.now();
    } catch (e) {
      dealsState.error = e.code || 'other';
    }
    dealsState.busy = false; running = null; notify();
    // 4. Records: in the background, the page is usable meanwhile.
    loadLows();
  })();
  return running;
}

// Discount history for games on sale: LOWS_BATCH games per request, one
// request at a time, at most LOWS_PER_RUN games per refresh. IsThereAnyDeal
// limits requests per key; when it says "too many", records pause for the
// time it asks (kept in the device cache) and the page says so.
const LOWS_BATCH = 10;
let lowsRunning = false;
async function loadLows() {
  if (lowsRunning) return;
  const paused = store.dealsCache().lowsPause || 0;
  if (paused > Date.now()) { dealsState.itad = 'rate'; notify(); return; }
  lowsRunning = true;
  try {
    const now = Date.now();
    const cache0 = store.dealsCache();
    const onSale = candidates().map(c => c.appId).filter(id => cache0.prices[id]?.p?.pct > 0);
    const queue = needLows(onSale, cache0.lows, now).slice(0, LOWS_PER_RUN);
    dealsState.itad = '';
    dealsState.lows = queue.length ? { done: 0, total: queue.length } : null;
    notify();
    for (let i = 0; i < queue.length; i += LOWS_BATCH) {
      const part = queue.slice(i, i + LOWS_BATCH);
      let answer;
      try {
        answer = await getJson(`/lows?ids=${part.join(',')}`);
      } catch (e) {
        if (e.code === 'no_itad_key') { dealsState.itad = 'no_key'; break; }
        if (e.code === 'itad_bad_key') { dealsState.itad = 'bad_key'; break; }
        if (e.code === 'itad_rate_limit') {
          dealsState.itad = 'rate';
          store.setDealsCache({ ...store.dealsCache(), lowsPause: Date.now() + Math.min(3600, Math.max(60, e.retryAfter || 300)) * 1000 });
          break;
        }
        dealsState.itad = 'error'; break;
      }
      const cache = store.dealsCache();
      const next = { ...cache.lows };
      for (const id of part) if (answer?.lows?.[id]) next[id] = { at: Date.now(), l: { lows: answer.lows[id] } };
      store.setDealsCache({ ...cache, lows: next });
      dealsState.lows = { done: Math.min(queue.length, i + part.length), total: queue.length };
      notify();
    }
  } finally {
    lowsRunning = false;
    dealsState.lows = null;
    notify();
  }
}
