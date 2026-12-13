// Recommendations: new games (not in the list) that look like the games the
// person loves. Pure: entries and store items come in as arguments.
// Covered by tests/recs.test.mjs.
//
// 1. tasteWeights(): every Steam tag gets a weight from the games that carry
//    it: high score, "favourite" and many hours push it up, a low score down.
// 2. seedSets(): the strongest specific tags become a few tag sets; the proxy
//    (/discover) asks the Steam store for best-selling games with all tags of a set.
// 3. rankRecs(): candidates not in the list are scored by how well their own
//    tags match the taste, a little by their Steam reviews, then filtered.

// Tags that half of Steam has: they say little about taste, so they count
// less and never seed a search on their own.
export const GENERIC_TAGS = new Set([
  4182, 492, 19, 21, 597, 1756, 4166, 4191, 3871, 7481, 1684, 3942, 1697, 3839, 4305, 4136, 4726,
  4252, 4175, 5350, 3834, 3964, 3859, 1685, 3843, 7208, 4026, 4004, 1693, 6730, 1775, 4747,
]);
// Tags that are about money, access or content, not about the kind of game.
export const SKIP_SEED_TAGS = new Set([113, 493, 128, 12095, 6650, 5611, 4667, 4345, 24904]);

const TAGS_PER_GAME = 10;
const decay = i => 1 / (1 + 0.25 * i);
const GENERIC_FACTOR = 0.3;

// How much one game in the list says about taste (can be negative).
export function gameWeight(e) {
  let w = 0;
  if (e.score) w += (e.score - 6) * 0.75;          // 10 → 3, 8 → 1.5, 6 → 0, 3 → −2.25
  if (e.favorite) w += 2;
  const hours = (e.playtimeMinutes || 0) / 60;
  if (hours >= 2 && !(e.score && e.score < 6)) w += Math.min(2, Math.log2(hours) / 3);   // 8 h → 1, 64 h → 2
  return Math.round(w * 1000) / 1000;
}

const tagsOf = e => (e?.steam?.tagIds || []).slice(0, TAGS_PER_GAME);

// Map tagId → weight, the strongest tag = 1. Empty when nothing says anything.
// weightOf: how much one game counts (gameWeight = score, favourite and hours together).
export function tasteWeights(entries, weightOf = gameWeight) {
  const raw = new Map();
  for (const e of entries) {
    if (e.deleted) continue;
    const w = weightOf(e);
    if (!w) continue;
    tagsOf(e).forEach((tag, i) => {
      const k = GENERIC_TAGS.has(tag) ? GENERIC_FACTOR : 1;
      raw.set(tag, (raw.get(tag) || 0) + w * decay(i) * k);
    });
  }
  const max = Math.max(0, ...raw.values());
  const out = new Map();
  if (!max) return out;
  for (const [tag, v] of raw) out.set(tag, Math.round(v / max * 1000) / 1000);
  return out;
}

// Tag sets for the proxy: pairs of the strongest specific tags (close matches)
// and the three strongest alone (broader). At most 10, as the proxy allows.
export function seedSets(weights, max = 10) {
  const top = [...weights].filter(([tag, w]) => w > 0 && !GENERIC_TAGS.has(tag) && !SKIP_SEED_TAGS.has(tag))
    .sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 5).map(([tag]) => tag);
  const pairs = [[0, 1], [0, 2], [1, 2], [0, 3], [1, 3], [2, 3], [0, 4]];
  const sets = [];
  for (const [a, b] of pairs) if (top[a] && top[b]) sets.push([top[a], top[b]].sort((x, y) => x - y));
  for (const tag of top.slice(0, 3)) sets.push([tag]);
  return sets.slice(0, max);
}
// The proxy's sets parameter: "122.1695,1742".
export const setsParam = sets => sets.map(s => s.join('.')).join(',');

// Steam app ids already in the list (deleted marks too: the person removed them on purpose).
export function listedAppIds(entries) {
  const ids = new Set();
  for (const e of entries) {
    const m = /^steam:(\d+)$/.exec(e.id || '');
    if (m) ids.add(Number(m[1]));
    if (e.steamAppId) ids.add(e.steamAppId);
  }
  return ids;
}

// 0..1: how close the game's tags are to the person's taste.
export function tagMatch(tagIds, weights) {
  return Math.max(0, tagScore(tagIds, weights));
}
// The same without the floor at 0 (a disliked tag can pull below).
export function tagScore(tagIds, weights) {
  let sum = 0, norm = 0;
  (tagIds || []).slice(0, TAGS_PER_GAME).forEach((tag, i) => {
    sum += (weights.get(tag) || 0) * decay(i);
    norm += decay(i);
  });
  return norm ? sum / norm : 0;
}

// Steam reviews as 0..1: share of positive reviews, trusted more with more reviews.
export function reviewQuality(item) {
  const p = (item.reviewPercent || 0) / 100;
  const confidence = Math.min(1, Math.log10((item.reviewCount || 0) + 1) / 4);   // 10 000 reviews → full
  return p * confidence;
}

// Library taste as Tavi asked (2026-12-13): four signals, each scaled to 0..1
// over the tags and then averaged, so none dominates and each only lifts a tag:
// the pick's lead (score or favourite; a low score pulls down), hours played,
// games played in the last 4 weeks, and how common the tag is in the library.
export const RECENT_DAYS = 28;
const DAY_MS = 24 * 3600 * 1000;
export const hoursSignal = e => { const h = (e.playtimeMinutes || 0) / 60; return h >= 1 ? Math.log2(1 + h) : 0; };
export const recentSignal = (e, now) => (e.lastPlayed > 0 && now - e.lastPlayed <= RECENT_DAYS * DAY_MS ? 1 : 0);
// The person can switch parts off (view.tasteOff); the rest share the weight. All off = all on.
// The Deals page has a fifth part: like the Steam wishlist (DEAL_TASTE_PARTS).
export const TASTE_PARTS = ['lead', 'hours', 'recent', 'share'];
export const DEAL_TASTE_PARTS = [...TASTE_PARTS, 'wish'];
export const sanitizeTasteOff = (off, parts = TASTE_PARTS) => {
  const list = parts.filter(k => Array.isArray(off) && off.includes(k));
  return list.length < parts.length ? list : [];
};
// off: parts switched off (raw: may be all of them when `extra` parts are on).
export function tasteSignals(lead, now, off = []) {
  const all = { lead, hours: hoursSignal, recent: e => recentSignal(e, now), share: () => 1 };
  return TASTE_PARTS.filter(k => !off.includes(k)).map(k => all[k]);
}
// The taste's parts, each a weight map: [{ key, weights }].
// extra: more parts, { key, weights } (the wishlist's tags on the Deals page).
export function tasteParts(entries, lead, now = Date.now(), off = [], extra = []) {
  const all = { lead, hours: hoursSignal, recent: e => recentSignal(e, now), share: () => 1 };
  let keys = TASTE_PARTS.filter(k => !off.includes(k));
  if (!keys.length && !extra.length) keys = [...TASTE_PARTS];
  return [...keys.map(key => ({ key, weights: tasteWeights(entries, all[key]) })),
    ...extra.map(x => (x instanceof Map ? { key: 'extra', weights: x } : x))];
}
// How much each part gave to one game's match, strongest first: [{ key, pct }]
// (pct of all the parts' pull together; negative = it pulled down).
export function partShares(tagIds, parts) {
  const cs = parts.map(p => ({ key: p.key, c: tagScore(tagIds, p.weights) }));
  const total = cs.reduce((s, x) => s + Math.abs(x.c), 0);
  if (!total) return [];
  return cs.filter(x => x.c).sort((a, b) => b.c - a.c).map(x => ({ key: x.key, pct: Math.round(x.c / total * 100) }));
}
// Each part ranked against the other games of the list: pct = share of those
// games whose pull from this part is lower (92 = stronger than for 92% of them).
// All parts come from the same library, so their raw shares of one game's match
// are always alike; this shows what really sets the game apart. → tagIds →
// [{ key, pct }], strongest first.
export function partRanker(parts, refTagLists) {
  const sorted = parts.map(p => refTagLists.map(tags => tagScore(tags, p.weights)).sort((a, b) => a - b));
  return tagIds => parts.map((p, k) => {
    const s = tagScore(tagIds, p.weights);
    const arr = sorted[k];
    let lo = 0, hi = arr.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < s) lo = m + 1; else hi = m; }
    return { key: p.key, pct: arr.length ? Math.round(lo / arr.length * 100) : 0, s };
  }).filter(x => x.s > 0).sort((a, b) => b.pct - a.pct || b.s - a.s).map(({ key, pct }) => ({ key, pct }));
}
export function blendTaste(entries, lead, now = Date.now(), off = [], extra = []) {
  return combineParts(tasteParts(entries, lead, now, off, extra));
}
export function combineParts(list) {
  const parts = list.map(p => p.weights);
  const sum = new Map();
  for (const part of parts) for (const [tag, w] of part) sum.set(tag, (sum.get(tag) || 0) + w / parts.length);
  const max = Math.max(0, ...sum.values());
  const out = new Map();
  if (!max) return out;
  for (const [tag, v] of sum) out.set(tag, Math.round(v / max * 1000) / 1000);
  return out;
}

// Up to `n` games of the list that are most like the candidate: "similar to …".
// Closeness = cosine of the two games' tag vectors (strong tags count more,
// generic ones less), so one loved game with many broad tags cannot be "like"
// everything. How much a game is loved only breaks ties; it must be > 0.
const MIN_LIKE = 0.3;
const tagVector = tagIds => {
  const v = new Map();
  (tagIds || []).slice(0, TAGS_PER_GAME).forEach((tag, i) => v.set(tag, decay(i) * (GENERIC_TAGS.has(tag) ? GENERIC_FACTOR : 1)));
  return v;
};
const norm = v => Math.sqrt([...v.values()].reduce((s, x) => s + x * x, 0));
export function becauseOf(item, entries, n = 2, weightOf = gameWeight) {
  const a = tagVector(item.tagIds);
  const na = norm(a);
  if (!na) return [];
  return entries.filter(e => !e.deleted && weightOf(e) > 0)
    .map(e => {
      const b = tagVector(e.steam?.tagIds);
      let dot = 0;
      for (const [tag, x] of b) if (a.has(tag)) dot += x * a.get(tag);
      const nb = norm(b);
      return { e, s: nb ? dot / (na * nb) : 0, w: weightOf(e) };
    })
    .filter(x => x.s >= MIN_LIKE)
    .sort((x, y) => y.s - x.s || y.w - x.w || x.e.title.localeCompare(y.e.title))
    .slice(0, n).map(x => x.e);
}

export const RECS_DECK = ['all', 'good', 'verified'];
export const RECS_REVIEWS = [0, 70, 80, 90];
export const RECS_SORTS = ['match', 'review', 'newest'];
export const DEFAULT_RECS_VIEW = { deck: 'all', minReview: 70, sort: 'match', ua: false };
export const MIN_REVIEW_COUNT = 50;

export function sanitizeRecsView(v) {
  const x = v && typeof v === 'object' ? v : {};
  return {
    deck: RECS_DECK.includes(x.deck) ? x.deck : DEFAULT_RECS_VIEW.deck,
    minReview: RECS_REVIEWS.includes(x.minReview) ? x.minReview : DEFAULT_RECS_VIEW.minReview,
    sort: RECS_SORTS.includes(x.sort) ? x.sort : DEFAULT_RECS_VIEW.sort,
    ua: x.ua === true,
  };
}

// items: { [appId]: item from the proxy }. hidden(appId) → true for games
// never to show (the ignore list, Russian developers). Returns [{ item, score, because: [entry] }].
export function rankRecs(items, entries, view = DEFAULT_RECS_VIEW, { hidden = () => false, limit = 120 } = {}) {
  const v = sanitizeRecsView(view);
  const weights = tasteWeights(entries);
  if (!weights.size) return [];
  const listed = listedAppIds(entries);
  const out = [];
  for (const item of Object.values(items || {})) {
    if (!item || !Number.isInteger(item.appId) || listed.has(item.appId) || hidden(item.appId)) continue;
    if ((item.reviewCount || 0) < MIN_REVIEW_COUNT || (item.reviewPercent || 0) < v.minReview) continue;
    if (v.deck === 'verified' && item.deck !== 3) continue;
    if (v.deck === 'good' && item.deck !== 3 && item.deck !== 2) continue;
    if (v.ua && !item.uaOfficial) continue;
    const match = tagMatch(item.tagIds, weights);
    if (match <= 0) continue;
    out.push({ item, match, score: match * (0.6 + 0.4 * reviewQuality(item)) });
  }
  const cmp = {
    match: (a, b) => b.score - a.score,
    review: (a, b) => b.item.reviewPercent - a.item.reviewPercent || b.item.reviewCount - a.item.reviewCount,
    newest: (a, b) => (b.item.released || 0) - (a.item.released || 0),
  }[v.sort];
  // The best matches first, then the chosen order among them.
  const best = out.sort((a, b) => b.score - a.score || a.item.appId - b.item.appId).slice(0, limit);
  return best.sort((a, b) => cmp(a, b) || a.item.appId - b.item.appId)
    .map(r => ({ ...r, because: becauseOf(r.item, entries) }));
}

// A list entry for a recommended game the person wants to keep in sight.
export function entryFromRec(item) {
  return {
    title: item.name,
    source: 'steam',
    steamAppId: item.appId,
    status: 'considering',
    genres: item.genres || [],
    steam: {
      deck: item.deck, uaOfficial: item.uaOfficial, uaAudio: item.uaAudio,
      reviewPercent: item.reviewPercent, reviewCount: item.reviewCount, reviewScore: item.reviewScore,
      tagIds: item.tagIds, developers: item.developers || [], cover: item.cover || '', header: item.header || '',
    },
  };
}
