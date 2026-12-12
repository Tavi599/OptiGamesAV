// Deals: which games to watch and how good today's discount is. Pure: no DOM,
// no network, no storage. Covered by tests/deals.test.mjs.
//
// Watched games = the Steam wishlist + library games the person does not own
// yet (family library, games added by hand to plan or consider). Prices come
// from the Steam store in the Ukrainian region (hryvnias, in kopecks). Record
// lows are the biggest discount (%) over 6 months and 2 years from
// IsThereAnyDeal; the price at that discount is today's regular price × cut.

export const HOUR = 3600 * 1000;
export const PRICE_TTL = HOUR;
export const LOWS_TTL = 12 * HOUR;
export const WISHLIST_TTL = HOUR;
export const DEAL_SORTS = ['record', 'cut', 'price', 'ends'];
export const DEAL_SHOW = ['all', 'records'];
export const DEAL_FROM = ['all', 'wishlist', 'library'];

const WANT_STATUSES = ['planned', 'considering'];

// Does the person want to buy this library game? Steam games only.
// ownedIds: Set of appIds from the last Steam sync, or null when unknown.
export function wantsToBuy(entry, ownedIds) {
  if (!entry || entry.deleted || !entry.steamAppId) return false;
  if (ownedIds) return !ownedIds.has(entry.steamAppId) && entry.status !== 'dropped';
  // No Steam profile yet: nothing is known to be owned, so planned and
  // considered games are the wish list.
  return entry.family || WANT_STATUSES.includes(entry.status);
}

// → [{ appId, entryId, title, wishlist, library }], one per Steam app.
// exclude(appId, entry|null) → true hides the game (ignore list, RU developers).
export function dealCandidates({ entries = [], ownedIds = null, wishlist = [], exclude = () => false }) {
  const byApp = new Map();
  for (const e of entries) {
    if (!e || e.deleted || !e.steamAppId) continue;
    byApp.set(e.steamAppId, e);
  }
  const out = new Map();
  for (const w of wishlist) {
    if (!Number.isInteger(w?.appId) || w.appId <= 0 || out.has(w.appId)) continue;
    const e = byApp.get(w.appId) || null;
    // A wishlisted game that is already owned (bought, wishlist not cleaned).
    if (ownedIds?.has(w.appId)) continue;
    out.set(w.appId, { appId: w.appId, entryId: e?.id || null, title: e?.title || '', wishlist: true, library: Boolean(e) });
  }
  for (const e of byApp.values()) {
    if (!wantsToBuy(e, ownedIds)) continue;
    const have = out.get(e.steamAppId);
    if (have) have.library = true;
    else out.set(e.steamAppId, { appId: e.steamAppId, entryId: e.id, title: e.title, wishlist: false, library: true });
  }
  return [...out.values()].filter(c => !exclude(c.appId, c.entryId ? byApp.get(c.appId) : null));
}

// Price at a given cut of the regular price, in kopecks (whole hryvnias).
export const priceAtCut = (original, cut) => Math.round(original * (1 - cut / 100) / 100) * 100;

// One deal row: the candidate + today's price + how it compares to past sales.
// record: 'y2' (best in 2 years), 'm6' (best in 6 months) or ''.
export function dealRow(cand, price, lowsAnswer) {
  if (!price || !(price.pct > 0)) return null;
  const lows = lowsAnswer?.lows || null;
  const best = k => (lows?.[k] ? { cut: lows[k].cut, at: lows[k].at, price: priceAtCut(price.original, lows[k].cut) } : null);
  const m6 = best('m6');
  const y2 = best('y2');
  // No sale in the window at all means today's is the best in it.
  const beats = w => Boolean(lows) && (!w || price.pct >= w.cut);
  const record = beats(y2) ? 'y2' : beats(m6) ? 'm6' : '';
  return {
    ...cand,
    title: cand.title || price.name || `App ${cand.appId}`,
    final: price.final, original: price.original, pct: price.pct, ends: price.ends || 0,
    cover: price.cover || '', header: price.header || '',
    lowsKnown: Boolean(lows), m6, y2, record,
    itadSlug: lowsAnswer?.slug || '',
  };
}

const RECORD_RANK = { y2: 2, m6: 1, '': 0 };
export function sortDeals(rows, by = 'record') {
  const cmp = {
    record: (a, b) => RECORD_RANK[b.record] - RECORD_RANK[a.record] || b.pct - a.pct || a.final - b.final,
    cut: (a, b) => b.pct - a.pct || a.final - b.final,
    price: (a, b) => a.final - b.final || b.pct - a.pct,
    // Sales without a known end go last.
    ends: (a, b) => (a.ends || Infinity) - (b.ends || Infinity) || b.pct - a.pct,
  }[by] || (() => 0);
  return rows.slice().sort((a, b) => cmp(a, b) || a.title.localeCompare(b.title));
}

export function filterDeals(rows, { show = 'all', from = 'all' } = {}) {
  return rows.filter(r => (show !== 'records' || r.record)
    && (from === 'all' || (from === 'wishlist' ? r.wishlist : r.library)));
}

// Kopecks → "318 ₴" / "318,50 ₴".
export function fmtUah(kopecks, lang = 'uk') {
  const n = (Number(kopecks) || 0) / 100;
  const whole = Number.isInteger(n);
  const s = n.toLocaleString(lang === 'uk' ? 'uk-UA' : 'en-GB', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
  return `${s} ₴`;
}

export const fresh = (at, ttl, now) => Number(at) > 0 && now - at < ttl;

// Which app ids need a price: no cached price or an old one.
export const needPrices = (cands, cache, now) =>
  cands.map(c => c.appId).filter(id => !fresh(cache?.[id]?.at, PRICE_TTL, now));

// Which games on sale need their discount history (cached for LOWS_TTL).
export const needLows = (appIds, cache, now) => appIds.filter(id => !fresh(cache?.[id]?.at, LOWS_TTL, now));

// Device cache, as stored by store.js: { prices: { [appId]: { at, p } },
// lows: { [appId]: { at, l } }, wishlist: { steamId, at, games } }.
export function sanitizeDealsCache(raw, now = Date.now()) {
  const out = { prices: {}, lows: {}, wishlist: null };
  if (!raw || typeof raw !== 'object') return out;
  // Drop entries older than a week so the cache does not grow forever.
  const keep = at => Number(at) > 0 && now - at < 7 * 24 * HOUR;
  for (const [id, v] of Object.entries(raw.prices || {})) if (keep(v?.at)) out.prices[id] = v;
  for (const [id, v] of Object.entries(raw.lows || {})) if (keep(v?.at)) out.lows[id] = v;
  const w = raw.wishlist;
  if (w && /^7656119\d{10}$/.test(w.steamId || '') && Array.isArray(w.games) && keep(w.at)) out.wishlist = w;
  return out;
}
