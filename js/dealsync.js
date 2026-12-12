// Deals runner: asks the proxy for the Steam wishlist, Ukrainian store prices
// and discount history, keeps them in the device cache (store.dealsCache) and
// tells the Deals page when something arrives. Pure rules are in deals.js.
import { getJson, proxyReady, discoverSale } from './steam.js';
import { store } from './store.js';
import { dealCandidates, recCandidates, needPrices, needLows, fresh, WISHLIST_TTL, SALE_TTL, RECS_IN_DEALS } from './deals.js';
import { tasteWeights, seedSets, setsParam } from './recs.js';

// Taste tag sets, as on the Recommendations page (pages.js).
const recsParam = () => setsParam(seedSets(tasteWeights(store.list())));

const PRICE_BATCH = 100;
const LOWS_PARALLEL = 6;
// At most this many history lookups per refresh; the rest come next time.
const LOWS_PER_RUN = 150;

// state: { busy (search and prices), error ('' | code), itad ('' | 'no_key' | 'bad_key' | 'error'), at,
//   lows: { done, total } while records load in the background, else null }
export const dealsState = { busy: false, error: '', itad: '', at: 0, lows: null };
const listeners = new Set();
export const onDeals = fn => listeners.add(fn);
const notify = () => listeners.forEach(fn => fn(dealsState));

const ownedIds = () => (Array.isArray(store.settings.steamOwned) ? new Set(store.settings.steamOwned) : null);
// Ignore list and "russian developers" (ru.js, by setting).
const exclude = appId => store.hiddenFromOffers(appId);

export function candidates() {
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
  if (!sale || sale.end || dealsState.busy || sale.pages >= SALE_MAX_PAGES) return;
  dealsState.busy = true; dealsState.error = ''; notify();
  let added = 0;
  try {
    const items = await discoverSale(sale.sets, sale.pages);
    const next = { ...sale.items };
    for (const [id, it] of Object.entries(items)) if (!next[id]) { next[id] = it; added++; }
    store.setDealsCache({ ...store.dealsCache(), sale: { ...sale, items: next, pages: sale.pages + 1, end: !added } });
  } catch (e) {
    dealsState.error = e.code || 'other';
  }
  dealsState.busy = false;
  await refreshDeals();
  return added;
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
          cache = { ...cache, sale: { at: now, sets: param, items: await discoverSale(param), pages: 1, end: false } };
          store.setDealsCache(cache);
        } catch { /* keep the old candidates; the wishlist still works */ }
      }
      // 3. Today's prices.
      const cands = candidates();
      const ids = force ? cands.map(c => c.appId) : needPrices(cands, cache.prices, now);
      for (let i = 0; i < ids.length; i += PRICE_BATCH) {
        const { prices } = await getJson(`/prices?ids=${ids.slice(i, i + PRICE_BATCH).join(',')}`);
        const next = { ...cache.prices };
        for (const id of ids.slice(i, i + PRICE_BATCH)) next[id] = { at: now, p: prices?.[id] || null };
        cache = { ...cache, prices: next };
        store.setDealsCache(cache);
        notify();
      }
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

// Discount history for games on sale, a few at a time, with progress.
let lowsRunning = false;
async function loadLows() {
  if (lowsRunning) return;
  lowsRunning = true;
  try {
    const now = Date.now();
    let cache = store.dealsCache();
    const onSale = candidates().map(c => c.appId).filter(id => cache.prices[id]?.p?.pct > 0);
    const queue = needLows(onSale, cache.lows, now).slice(0, LOWS_PER_RUN);
    dealsState.itad = '';
    dealsState.lows = queue.length ? { done: 0, total: queue.length } : null;
    notify();
    for (let i = 0; i < queue.length; i += LOWS_PARALLEL) {
      const part = queue.slice(i, i + LOWS_PARALLEL);
      const answers = await Promise.all(part.map(id => getJson(`/lows?appid=${id}`).catch(e => ({ error: e.code || 'other' }))));
      if (answers.some(a => a.error === 'no_itad_key')) { dealsState.itad = 'no_key'; break; }
      if (answers.some(a => a.error === 'itad_bad_key')) { dealsState.itad = 'bad_key'; break; }
      cache = store.dealsCache();
      const next = { ...cache.lows };
      part.forEach((id, k) => { if (!answers[k].error) next[id] = { at: Date.now(), l: { slug: answers[k].slug || '', lows: answers[k].lows || null } }; });
      store.setDealsCache({ ...cache, lows: next });
      if (answers.every(a => a.error)) { dealsState.itad = 'error'; break; }
      dealsState.lows = { done: Math.min(queue.length, i + part.length), total: queue.length };
      notify();
    }
  } finally {
    lowsRunning = false;
    dealsState.lows = null;
    notify();
  }
}
