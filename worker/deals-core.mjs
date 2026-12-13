// Pure part of the deals proxy: Steam prices in the Ukrainian store, the Steam
// wishlist and the biggest past discounts from IsThereAnyDeal. No network here
// (index.mjs fetches), so tests/deals-core.test.mjs runs it on recorded answers.
//
// Prices: IStoreBrowseService/GetItems with country_code UA answers in hryvnias.
// Record lows: IsThereAnyDeal keeps the price history, but its "UA" region is in
// US dollars, not Steam's hryvnia prices. Steam sales use the same percentage in
// every region, so we take the biggest cut (%) from the history and the app
// applies it to today's regular price in hryvnias. SteamDB is not used: it has no
// public API and its FAQ forbids scraping.

import { assetPath, parseItem } from './steam-core.mjs';

const STEAM_API = 'https://api.steampowered.com';
export const ITAD = 'https://api.isthereanydeal.com';
export const ITAD_STEAM_SHOP = 61;
export const DEALS_COUNTRY = 'UA';
const DEAL_DAY = 24 * 3600 * 1000;
export const WINDOWS = { m6: 183 * DEAL_DAY, y2: 730 * DEAL_DAY };

export function pricesUrl(appIds) {
  const input = {
    ids: appIds.map(appid => ({ appid })),
    context: { language: 'english', country_code: DEALS_COUNTRY },
    data_request: { include_assets: true, include_tag_count: 20, include_reviews: true, include_supported_languages: true },
  };
  return `${STEAM_API}/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`;
}

const cents = v => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
};
// GetItems answer → { [appId]: { name, final, original, pct, ends, cover, header, genres, tagIds,
//   reviewPercent, reviewCount, reviewScore, uaOfficial, uaAudio } | null }.
// Prices are in kopecks; original = final when there is no sale; null = not sold
// in the Ukrainian store (or free, or unknown).
export function parsePrices(json) {
  const list = json?.response?.store_items;
  if (!Array.isArray(list)) return null;
  const out = {};
  for (const it of list) {
    const appId = Number(it?.appid ?? it?.id);
    if (!Number.isInteger(appId) || appId <= 0) continue;
    const bpo = it.best_purchase_option;
    const final = cents(bpo?.final_price_in_cents);
    if (it.success !== 1 || !bpo || final === null || final === 0) { out[appId] = null; continue; }
    const original = Math.max(final, cents(bpo.original_price_in_cents) ?? final);
    const pct = Number.isInteger(bpo.discount_pct) && bpo.discount_pct > 0 && bpo.discount_pct < 100
      ? bpo.discount_pct : (original > final ? Math.round((1 - final / original) * 100) : 0);
    const ends = Math.max(0, ...(Array.isArray(bpo.active_discounts) ? bpo.active_discounts : [])
      .map(d => Number(d?.discount_end_date) || 0)) * 1000;
    const meta = parseItem(it);
    out[appId] = {
      name: String(it.name || '').slice(0, 200),
      final, original, pct, ends,
      cover: assetPath(it.assets, 'library_capsule'),
      header: assetPath(it.assets, 'header'),
      genres: meta?.genres || [],
      // Steam tags (strongest first): taste match on the Deals page, also for wishlist games.
      tagIds: (meta?.tagIds || []).slice(0, 10),
      reviewPercent: meta?.reviewPercent || 0, reviewCount: meta?.reviewCount || 0, reviewScore: meta?.reviewScore || 0,
      uaOfficial: Boolean(meta?.uaOfficial), uaAudio: Boolean(meta?.uaAudio),
    };
  }
  return out;
}

// Steam wishlist (public profiles only; no key needed).
export const wishlistUrl = steamId => `${STEAM_API}/IWishlistService/GetWishlist/v1/?steamid=${steamId}`;
// → [{ appId, added (ms) }] or null when Steam gave nothing usable.
export function parseWishlist(json) {
  const items = json?.response?.items;
  if (!Array.isArray(items)) return json?.response ? [] : null;
  return items.filter(i => Number.isInteger(i?.appid) && i.appid > 0)
    .map(i => ({ appId: i.appid, added: (Number(i.date_added) || 0) * 1000 }));
}

// IsThereAnyDeal: Steam app id → ITAD game id, then the Steam price history.
// Many Steam apps at once: POST ["app/620", …] → { "app/620": "<ITAD game id>" | null }.
export const LOWS_BATCH = 10;
export const itadBulkLookupUrl = key => `${ITAD}/lookup/id/shop/${ITAD_STEAM_SHOP}/v1?key=${encodeURIComponent(key)}`;
export const itadBulkBody = appIds => JSON.stringify(appIds.map(id => `app/${id}`));
export function parseItadBulk(json, appIds) {
  const out = {};
  for (const id of appIds) {
    const v = json?.[`app/${id}`];
    out[id] = typeof v === 'string' && /^[\w-]{8,64}$/.test(v) ? v : null;
  }
  return out;
}
export const itadLookupUrl = (key, appId) =>
  `${ITAD}/games/lookup/v1?key=${encodeURIComponent(key)}&appid=${appId}`;
export const parseItadLookup = json =>
  (json?.found && typeof json.game?.id === 'string' ? { id: json.game.id, slug: String(json.game.slug || '') } : null);

// RFC 3339 without milliseconds: 2024-12-12T13:52:00Z (ITAD answers 400 to other forms).
export const isoSeconds = ms => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
export const itadHistoryUrl = (key, gameId, since) =>
  `${ITAD}/games/history/v2?key=${encodeURIComponent(key)}&id=${encodeURIComponent(gameId)}` +
  `&country=${DEALS_COUNTRY}&shops=${ITAD_STEAM_SHOP}&since=${encodeURIComponent(isoSeconds(since))}`;

// History (price changes, newest first or any order) → the biggest cut in each
// window: { m6: { cut, at } | null, y2: { cut, at } | null }. "at" = when that
// price started (ms). A window with no sale at all gives null.
export function lowsFromHistory(history, now) {
  const out = { m6: null, y2: null };
  if (!Array.isArray(history)) return out;
  for (const h of history) {
    const at = Date.parse(h?.timestamp);
    const cut = Number(h?.deal?.cut);
    if (!Number.isFinite(at) || !Number.isFinite(cut) || cut <= 0 || cut >= 100) continue;
    for (const [k, span] of Object.entries(WINDOWS)) {
      if (now - at > span) continue;
      // Same cut again: keep the latest time it happened.
      if (!out[k] || cut > out[k].cut || (cut === out[k].cut && at > out[k].at)) out[k] = { cut: Math.round(cut), at };
    }
  }
  return out;
}
