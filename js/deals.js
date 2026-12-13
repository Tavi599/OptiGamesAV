// Deals: which games to watch and how good today's discount is. Pure: no DOM,
// no network, no storage. Covered by tests/deals.test.mjs.
//
// Watched games = the Steam wishlist + recommended games (recs.js taste match,
// weighted by how current the game is). Prices come
// from the Steam store in the Ukrainian region (hryvnias, in kopecks). Record
// lows are the biggest discount (%) over 6 months and 2 years from
// IsThereAnyDeal; the price at that discount is today's regular price × cut.
import { rankRecs, tasteWeights, becauseOf, sanitizeTasteOff, DEAL_TASTE_PARTS } from './recs.js';
import { tasteContext, pickShare, reviewStep, passesStep, strictestStep, PICK_MORE_MAX } from './filters.js';
import { entryGenres } from './genres.js';

export const HOUR = 3600 * 1000;
export const PRICE_TTL = HOUR;
export const LOWS_TTL = 12 * HOUR;
export const WISHLIST_TTL = HOUR;

export const DEAL_SORTS = ['record', 'fit', 'match', 'review', 'cut', 'price', 'ends'];
// Ukrainian filter: any / official Ukrainian (interface or subtitles) / Ukrainian voice-over.
export const DEAL_UA = ['', 'ua', 'audio'];
// Minimum share of positive Steam reviews, %.
export const DEAL_REVIEWS = [0, 70, 80, 90];
export const DEAL_SHOW = ['all', 'records'];
export const DEAL_FROM = ['all', 'wishlist', 'recs'];
// Minimum discount filter, %.
export const DEAL_CUTS = [0, 20, 50, 75];
export const RECS_IN_DEALS = 300;
export const SALE_TTL = 3 * HOUR;

// How current a game is (0.35..1): released in the last 3 years = 1, then less
// each year; a game many people still review keeps more of it.
export function relevance(released, reviewCount = 0, now = Date.now()) {
  if (!(released > 0)) return 0.6;
  const years = Math.max(0, (now - released) / (365.25 * 24 * HOUR));
  const base = years <= 3 ? 1 : Math.max(0.35, 1 - (years - 3) * 0.07);
  const alive = Math.min(0.15, Math.log10((reviewCount || 0) + 1) / 40);   // 100 000 reviews → +0.125
  return Math.min(1, base + (years > 3 ? alive : 0));
}

// Recommended games (recs.js taste match × Steam reviews) weighted by how
// current they are → [{ appId, title, fit, because: [titles] }], best first.
export function recCandidates(items, entries, { hidden = () => false, now = Date.now(), limit = RECS_IN_DEALS } = {}) {
  const ranked = rankRecs(items, entries, { minReview: 70, sort: 'match' }, { hidden, limit: limit * 3 });
  return ranked
    .map(r => ({ appId: r.item.appId, title: r.item.name, fit: r.score * relevance(r.item.released, r.item.reviewCount, now),
      because: r.because.map(e => e.title), genres: r.item.genres || [], tagIds: (r.item.tagIds || []).slice(0, 10),
      reviewPercent: r.item.reviewPercent || 0, reviewCount: r.item.reviewCount || 0, reviewScore: r.item.reviewScore || 0,
      uaOfficial: Boolean(r.item.uaOfficial), uaAudio: Boolean(r.item.uaAudio) }))
    .sort((a, b) => b.fit - a.fit || a.appId - b.appId)
    .slice(0, limit);
}

// → [{ appId, entryId, title, wishlist, rec, fit, because }], one per Steam app.
// recs: from recCandidates(). exclude(appId, entry|null) → true hides the game
// (ignore list, RU developers).
export function dealCandidates({ entries = [], ownedIds = null, wishlist = [], recs = [], exclude = () => false }) {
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
    out.set(w.appId, { appId: w.appId, entryId: e?.id || null, title: e?.title || '', wishlist: true, rec: false, fit: 0, because: [], tagIds: e?.steam?.tagIds || [] });
  }
  for (const r of recs) {
    // Recommendations never include games in the list (recs.js); owned ones are skipped too.
    if (!Number.isInteger(r?.appId) || ownedIds?.has(r.appId)) continue;
    const have = out.get(r.appId);
    if (have) Object.assign(have, { rec: true, fit: r.fit, because: r.because || [], tagIds: have.tagIds?.length ? have.tagIds : r.tagIds || [] });
    else out.set(r.appId, { appId: r.appId, entryId: null, title: r.title || '', wishlist: false, rec: true, fit: r.fit || 0, because: r.because || [], genres: r.genres || [], tagIds: r.tagIds || [] });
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
    genres: Array.isArray(price.genres) && price.genres.length ? price.genres : (cand.genres || []),
    tagIds: Array.isArray(price.tagIds) && price.tagIds.length ? price.tagIds : (cand.tagIds || []),
    // Steam reviews: from the price answer, else from the recommendation data.
    reviewPercent: price.reviewPercent || cand.reviewPercent || 0,
    reviewCount: price.reviewCount || cand.reviewCount || 0,
    reviewScore: price.reviewScore || cand.reviewScore || 0,
    // Official Ukrainian from Steam's supported languages (price answer or recommendation data).
    uaOfficial: Boolean(price.uaOfficial || cand.uaOfficial),
    uaAudio: Boolean(price.uaAudio || cand.uaAudio),
    lowsKnown: Boolean(lows), m6, y2, record,
  };
}

const RECORD_RANK = { y2: 2, m6: 1, '': 0 };
export function sortDeals(rows, by = 'record') {
  const cmp = {
    record: (a, b) => RECORD_RANK[b.record] - RECORD_RANK[a.record] || b.pct - a.pct || a.final - b.final,
    // Recommended games by how well they fit and how current they are; the rest after, records first.
    // Taste match: the view puts r.match on the rows first.
    match: (a, b) => (b.match || 0) - (a.match || 0) || RECORD_RANK[b.record] - RECORD_RANK[a.record] || b.pct - a.pct,
    fit: (a, b) => (b.fit || 0) - (a.fit || 0) || RECORD_RANK[b.record] - RECORD_RANK[a.record] || b.pct - a.pct,
    review: (a, b) => (b.reviewPercent || 0) - (a.reviewPercent || 0) || (b.reviewCount || 0) - (a.reviewCount || 0),
    cut: (a, b) => b.pct - a.pct || a.final - b.final,
    price: (a, b) => a.final - b.final || b.pct - a.pct,
    // Sales without a known end go last.
    ends: (a, b) => (a.ends || Infinity) - (b.ends || Infinity) || b.pct - a.pct,
  }[by] || (() => 0);
  return rows.slice().sort((a, b) => cmp(a, b) || a.title.localeCompare(b.title));
}

export function filterDeals(rows, { show = 'all', from = 'all', minCut = 0, genre = '', minReview = 0, ua = '' } = {}) {
  return rows.filter(r => (show !== 'records' || r.record)
    && r.pct >= (Number(minCut) || 0)
    && (!ua || (ua === 'audio' ? r.uaAudio : r.uaOfficial))
    && (!(Number(minReview) > 0) || (r.reviewPercent || 0) >= Number(minReview))
    && (!genre || (r.genres || []).includes(genre))
    && (from === 'all' || Boolean(from === 'wishlist' ? r.wishlist : r.rec)));
}

// Kopecks → "318 ₴" / "318,50 ₴".
export function fmtUah(kopecks, lang = 'uk') {
  const n = (Number(kopecks) || 0) / 100;
  const whole = Number.isInteger(n);
  const s = n.toLocaleString(lang === 'uk' ? 'uk-UA' : 'en-GB', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
  return `${s} ₴`;
}

export const fresh = (at, ttl, now) => Number(at) > 0 && now - at < ttl;

// Which app ids need a price: no cached price, an old one, or one from before
// the proxy sent Steam tags (the "like my wishlist" pick needs them).
export const needPrices = (cands, cache, now) =>
  cands.map(c => c.appId).filter(id => !fresh(cache?.[id]?.at, PRICE_TTL, now) || (cache[id].p && !Array.isArray(cache[id].p.tagIds)));

// Which games on sale need their discount history (cached for LOWS_TTL).
export const needLows = (appIds, cache, now) => appIds.filter(id => !fresh(cache?.[id]?.at, LOWS_TTL, now));

// Keeps only what ranking and the page need from /discover items, so the
// device cache stays small when "search further" adds pages.
export function slimSaleItems(items) {
  const out = {};
  for (const [id, it] of Object.entries(items || {})) {
    if (!it || !Number.isInteger(it.appId)) continue;
    out[id] = { appId: it.appId, name: String(it.name || '').slice(0, 200), tagIds: (it.tagIds || []).slice(0, 10), genres: it.genres || [],
      reviewPercent: it.reviewPercent || 0, reviewCount: it.reviewCount || 0, released: it.released || 0, cover: it.cover || '', header: it.header || '' };
  }
  return out;
}

// Genres present in the rows, most common first: the genre filter's options.
export function dealGenres(rows) {
  const n = new Map();
  for (const r of rows) for (const g of r.genres || []) n.set(g, (n.get(g) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([g, count]) => ({ genre: g, count }));
}

// Device cache, as stored by store.js: { prices: { [appId]: { at, p } },
// lows: { [appId]: { at, l } }, wishlist: { steamId, at, games },
// sale: { at, sets, items, pages, end } (recommendation candidates on sale now;
// pages = how many pages of the sale search are loaded, end = no more) }.
export function sanitizeDealsCache(raw, now = Date.now()) {
  const out = { prices: {}, lows: {}, wishlist: null, sale: null, lowsPause: 0 };
  if (!raw || typeof raw !== 'object') return out;
  // Drop entries older than a week so the cache does not grow forever.
  const keep = at => Number(at) > 0 && now - at < 7 * 24 * HOUR;
  for (const [id, v] of Object.entries(raw.prices || {})) if (keep(v?.at)) out.prices[id] = v;
  for (const [id, v] of Object.entries(raw.lows || {})) if (keep(v?.at)) out.lows[id] = v;
  const w = raw.wishlist;
  if (w && /^7656119\d{10}$/.test(w.steamId || '') && Array.isArray(w.games) && keep(w.at)) out.wishlist = w;
  if (Number(raw.lowsPause) > now) out.lowsPause = Number(raw.lowsPause);
  const sale = raw.sale;
  if (sale && typeof sale.sets === 'string' && sale.items && typeof sale.items === 'object' && keep(sale.at)) {
    out.sale = { ...sale, pages: Number.isInteger(sale.pages) && sale.pages > 0 ? sale.pages : 1, end: sale.end === true };
  }
  return out;
}

// Picks on the Deals page: one taste pick (its parts are tuned in the "Taste"
// menu, with a fifth part: like the wishlist), plus gems and masterpieces with
// the library's review bars. The taste pick keeps the closest fifth of the
// deals (another fifth per "show more").
export const DEAL_PICKS = ['taste', 'gems', 'acclaimed'];
const TASTE_DEAL_PICKS = ['taste'];
export const dealPickMoreMax = pick => (TASTE_DEAL_PICKS.includes(pick) ? PICK_MORE_MAX : ['gems', 'acclaimed'].includes(pick) ? 2 : 0);
// A deal row as a library-like entry, for the taste functions.
const asEntry = r => ({ id: `deal:${r.appId}`, title: r.title, genres: r.genres || [],
  steam: { tagIds: r.tagIds || [], reviewPercent: r.reviewPercent || 0, reviewCount: r.reviewCount || 0 } });

// The deals taste. entries = the library; wish = wishlist games as
// [{ appId, title, tagIds, genres }] (on sale or not). opts: { genre, tasteOff }.
// Library part: scores and favourites together, hours, last 4 weeks, tag share
// (own Steam games, filters.js tasteContext); wishlist part: the wishlist's tags.
// → { match(row) → 0..1, like(row) → [entries], judged(row) }.
// rows (optional): the deals shown, to rank the taste parts against.
export function dealTaste(pick, entries, wish, { genre = '', tasteOff = [], rows = null } = {}, now = Date.now()) {
  const off = sanitizeTasteOff(tasteOff, DEAL_TASTE_PARTS);
  const tagged = wish.filter(w => w.tagIds?.length).map(w => ({ ...asEntry(w), wish: true }));
  const inGenre = genre ? tagged.filter(e => entryGenres(e).has(genre)) : tagged;
  const wishSrc = inGenre.length >= 3 ? inGenre : tagged;
  const useWish = !off.includes('wish') && wishSrc.length > 0;
  const extra = useWish ? [{ key: 'wish', weights: tasteWeights(wishSrc, () => 1) }] : [];
  const ctx = tasteContext(entries, '', { genres: genre ? [genre] : [], tasteOff: off.filter(k => k !== 'wish') }, now, extra);
  let rank = null;
  const refTags = rows ? rows.filter(r => r.tagIds?.length).map(r => r.tagIds) : null;
  const likeFrom = useWish ? [...ctx.source, ...wishSrc] : ctx.source;
  const weightOf = e => (e.wish ? 1 : ctx.weightOf(e));
  return {
    match: r => ctx.match(asEntry(r)),
    shares: r => (refTags ? (rank ||= ctx.ranker(refTags))(r.tagIds) : ctx.shares(asEntry(r))),
    like: r => (r.tagIds?.length ? becauseOf({ tagIds: r.tagIds }, likeFrom.filter(e => e.id !== `deal:${r.appId}`), 2, weightOf) : []),
    judged: () => false,
  };
}

// Rows that a pick keeps. taste = dealTaste(…) of the same pick.
export function pickDeals(rows, pick, taste, pickMore = 0) {
  if (pick === 'gems' || pick === 'acclaimed') {
    const step = reviewStep(pick, pickMore);
    return rows.filter(r => passesStep(step, r.reviewPercent || 0, r.reviewCount || 0));
  }
  if (!TASTE_DEAL_PICKS.includes(pick) || !taste) return rows;
  const cands = rows.filter(r => !taste.judged(r) && r.tagIds?.length);
  const scores = cands.map(taste.match).filter(x => x > 0).sort((a, b) => b - a);
  if (!scores.length) return [];
  const cut = scores[Math.max(0, Math.ceil(scores.length * pickShare(pickMore)) - 1)];
  return cands.filter(r => { const m = taste.match(r); return m > 0 && m >= cut; });
}

// Why a deal is in the pick → { match?, like: [titles], genres: [keys], step? }.
export function dealReason(r, pick, taste) {
  const out = { like: [], genres: [] };
  if (TASTE_DEAL_PICKS.includes(pick)) { out.match = Math.round(taste.match(r) * 100); out.shares = taste.shares?.(r) || []; }
  if (pick === 'gems' || pick === 'acclaimed') out.step = strictestStep(pick, r.reviewPercent || 0, r.reviewCount || 0);
  if (taste) {
    const like = taste.like(r);
    out.like = like.map(e => e.title);
    const mine = entryGenres(asEntry(r));
    out.genres = [...new Set(like.flatMap(e => [...entryGenres(e)]))].filter(g => mine.has(g)).slice(0, 3);
  }
  return out;
}
