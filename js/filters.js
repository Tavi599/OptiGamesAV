// Filter and sort registry. A new sort or filter is one object here; the
// library toolbar picks it up by itself. Pure: entries and view come in as
// arguments. Covered by tests/filters.test.mjs.
import { STATUSES, MARKS, SHELVES, DEFAULT_SHELVES } from './schema.js';
import { genreName } from './i18n.js';
import { hasMark } from './logic.js';
import { buildTaste, isLiked, CRITERIA } from './taste.js';
import { entryGenres } from './genres.js';

const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true });
// Empty values (no score, never played) always go last, whatever the direction.
const numeric = (field, get = (e, f) => e[f]) => (a, b, dir, ctx) => {
  const x = get(a, field, ctx) || 0, y = get(b, field, ctx) || 0;
  if (!x && !y) return byTitle(a, b);
  if (!x) return 1;
  if (!y) return -1;
  return (x - y) * dir || byTitle(a, b);
};

// Release date (ms, 0 = unknown): Steam's, else the one from the Epic library file.
export const releasedAt = e => (e.steam?.released > 0 ? e.steam.released : e.epicReleased > 0 ? e.epicReleased : 0);
const yearOf = e => (releasedAt(e) ? new Date(releasedAt(e)).getUTCFullYear() : null);

export const SORTS = [
  { id: 'score', defaultDir: -1, cmp: numeric('score') },
  { id: 'title', defaultDir: 1, cmp: (a, b, dir) => byTitle(a, b) * dir },
  { id: 'playtime', defaultDir: -1, cmp: numeric('playtimeMinutes') },
  { id: 'lastPlayed', defaultDir: -1, cmp: numeric('lastPlayed') },
  { id: 'added', defaultDir: -1, cmp: numeric('added') },
  { id: 'updated', defaultDir: -1, cmp: numeric('updated') },
  { id: 'review', defaultDir: -1, cmp: numeric('reviewPercent', (e, f) => e.steam?.[f]) },
  { id: 'reviewCount', defaultDir: -1, cmp: numeric('reviewCount', (e, f) => e.steam?.[f]) },
  { id: 'released', defaultDir: -1, cmp: numeric('released', releasedAt) },
  // How close the game's Steam tags are to the person's taste (as on the Recommendations tab).
  { id: 'match', defaultDir: -1, taste: true, cmp: numeric('match', (e, f, ctx) => ctx?.match(e)) },
  // Verified → playable → unsupported; not checked by Steam goes last.
  { id: 'deck', defaultDir: -1, cmp: numeric('deck', (e, f) => e.steam?.[f]) },
  { id: 'status', defaultDir: 1, cmp: (a, b, dir) =>
    (STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status)) * dir || byTitle(a, b) },
];

export const DEFAULT_VIEW = { q: '', status: 'all', favorite: false, genres: [], marks: [], source: 'all', deck: 'all', ua: 'all', family: 'hide', pick: 'all', pickMore: 0, minReview: 0, ranges: {}, sort: 'score', dir: -1,
  scores: [], hours: [], added: 0, decks: [], uas: [], years: [], pop: [], both: false };

// "From – to" filters. A game with no such value (no Steam data, no score)
// is left out while the range is set. Hours: 0 is a value (never played).
export const RANGES = {
  year: { get: e => yearOf(e), min: 1970, max: 2100, step: 1 },
  review: { get: e => (e.steam?.reviewCount ? e.steam.reviewPercent : null), min: 0, max: 100, step: 1 },
  reviews: { get: e => (e.steam ? e.steam.reviewCount || 0 : null), min: 0, max: 1e9, step: 1 },
  hours: { get: e => (e.playtimeMinutes || 0) / 60, min: 0, max: 1e6, step: 1 },
  score: { get: e => e.score || null, min: 1, max: 10, step: 0.5 },
};
const num = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
// { key: [from|null, to|null] } with only known keys and at least one end.
export function sanitizeRanges(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, r] of Object.entries(RANGES)) {
    if (!Array.isArray(raw[k])) continue;
    const clamp = v => (v === null ? null : Math.min(r.max, Math.max(r.min, v)));
    const a = clamp(num(raw[k][0])), b = clamp(num(raw[k][1]));
    if (a !== null || b !== null) out[k] = [a, b];
  }
  return out;
}
const inRanges = (e, ranges) => Object.entries(sanitizeRanges(ranges)).every(([k, [a, b]]) => {
  const v = RANGES[k].get(e);
  return v !== null && (a === null || v >= a) && (b === null || v <= b);
});

// Ready-made picks for finding something to play among many unknown games
// (e.g. a big Epic library), by Steam reviews and the person's taste.
//  - likeFav / likeScore: the fifth of the games closest (Steam tags) to the
//    person's favourites / to the games they scored highly;
//  - gems: well liked by few players ("hidden gems");
//  - acclaimed: loved by very many players.
export const PICKS = ['likeFav', 'likeScore', 'likeAny', 'gems', 'acclaimed'];
// The taste picks: one "By my taste" chip, counted from favourites, scores 8+ or both.
export const TASTE_BASES = ['likeAny', 'likeFav', 'likeScore'];
export const isTastePick = pick => TASTE_BASES.includes(pick === 'taste' ? 'likeScore' : pick);
// Taste picks: which own games count as "liked" for the taste, and which games
// are left out as already judged. likeFav: favourites; likeScore: scored 8+.
// Without a taste pick (the "match" sort, Deals): taste.js isLiked.
const TASTE_PICKS = {
  likeFav: { liked: e => Boolean(e.favorite), judged: e => e.favorite },
  likeScore: { liked: e => (e.score || 0) >= 8, judged: e => Boolean(e.score) },
  likeAny: { liked: isLiked, judged: e => Boolean(e.favorite || e.score) },
};
// Saved views and collections from before the split ("taste" = score + favourite).
const pickOf = v => (v.pick === 'taste' ? 'likeScore' : v.pick);
// 70 / 80 / 90 = that share of positive Steam reviews or more; -70 = below 70% (games with reviews only).
export const MIN_REVIEWS = [-70, 70, 80, 90];
const reviewBand = (e, n) => (n > 0 ? (e.steam?.reviewPercent || 0) >= n : Boolean(e.steam?.reviewCount) && (e.steam.reviewPercent || 0) < -n);
export const GEM = { minPercent: 85, minCount: 50, maxCount: 3000 };
export const ACCLAIMED = { minPercent: 90, minCount: 10000 };
// "Show more" loosens the review thresholds step by step (each step keeps the earlier games).
const GEM_STEPS = [GEM, { minPercent: 80, minCount: 50, maxCount: 10000 }, { minPercent: 75, minCount: 50, maxCount: 30000 }];
const ACCLAIMED_STEPS = [ACCLAIMED, { minPercent: 85, minCount: 5000 }, { minPercent: 80, minCount: 2000 }];
// Last "show more" step of a pick (0 = the pick has none).
export const pickMoreMax = pick => (pick === 'gems' ? GEM_STEPS.length - 1 : pick === 'acclaimed' ? ACCLAIMED_STEPS.length - 1
  : ['likeFav', 'likeScore', 'likeAny', 'taste'].includes(pick) ? PICK_MORE_MAX : 0);
// Review bar of gems / masterpieces at a "show more" step (deals use it too).
export const reviewStep = (pick, pickMore = 0) => stepOf({ pickMore }, pick === 'gems' ? GEM_STEPS : ACCLAIMED_STEPS);
export const passesStep = (s, p, n) => p >= s.minPercent && n >= s.minCount && (!s.maxCount || n < s.maxCount);
// The strictest bar a game passes (for the hint).
export const strictestStep = (pick, p, n) => (pick === 'gems' ? GEM_STEPS : ACCLAIMED_STEPS).find(s => passesStep(s, p, n)) || null;
const stepOf = (v, steps) => steps[Math.min(steps.length - 1, Math.max(0, Number(v?.pickMore) | 0))];
const TASTE_SHARE = 0.2;
// "Show more" under a taste pick: each step adds another fifth (view.pickMore = 0..4).
export const PICK_MORE_MAX = Math.round(1 / TASTE_SHARE) - 1;
export const pickShare = pickMore => shareOf({ pickMore });
const shareOf = v => TASTE_SHARE * (1 + Math.min(PICK_MORE_MAX, Math.max(0, Number(v?.pickMore) | 0)));
// Fewest favourites / well-scored games within the filters for a taste of their own.
export const MIN_TASTE_GAMES = 3;
const reviewOf = e => ({ p: e.steam?.reviewPercent || 0, n: e.steam?.reviewCount || 0 });

// What the taste pick and the "match" sort need, computed once per list.
// Taste = own Steam games only (not family, not Epic), judged by separate
// criteria (taste.js buildTaste). view (optional): the other filters; the taste
// then comes from the own games that fit them (e.g. the chosen genre, any
// status), and the top fifth is counted among the games the view shows. Fewer
// than 3 liked games within the filters → the whole own library's taste.
// opts: { wish, keys } for the Deals page (wishlist games; DEAL_CRITERIA).
export function tasteContext(entries, pick = '', view = null, now = Date.now(), { wish = [], keys = CRITERIA } = {}) {
  const tp = TASTE_PICKS[pick];
  const liked = tp ? tp.liked : isLiked;
  const live = entries.filter(e => !e.deleted);
  // Taste comes from the person's own Steam library: not the family's games, not Epic.
  const own = live.filter(e => entryShelves(e).includes('steam'));
  let source = own.length ? own : live;
  if (view) {
    const srcView = { ...DEFAULT_VIEW, ...view, pick: 'all', shelves: SHELVES, status: 'all', favorite: false };
    const src = source.filter(e => matches(e, srcView, null));
    // Too few liked games within the filters (e.g. a rare genre): the whole library's taste is steadier.
    if (src.filter(liked).length >= MIN_TASTE_GAMES) source = src;
  }
  const taste = buildTaste(source, { liked, off: view?.tasteOff || [], keys, wish, now });
  const match = taste.match;
  // The fifth is counted among the candidates: games already judged make the taste, they are not picked.
  const judged = tp?.judged || (() => false);
  const candView = view ? { ...DEFAULT_VIEW, ...view, pick: 'all' } : null;
  const scores = live.filter(e => e.steam?.tagIds?.length && !judged(e) && (!candView || matches(e, candView, null)))
    .map(match).filter(x => x > 0).sort((a, b) => b - a);
  const cut = scores.length ? scores[Math.max(0, Math.ceil(scores.length * shareOf(view)) - 1)] : Infinity;
  return { match, cut, explain: taste.explain };
}
const needsTaste = v => Boolean(TASTE_PICKS[pickOf(v)]) || SORTS.find(s => s.id === v.sort)?.taste;
const contextFor = (entries, v) => (needsTaste(v) ? tasteContext(entries, pickOf(v), v) : null);

export function pickMatches(entry, pick, ctx, view = null) {
  const { p, n } = reviewOf(entry);
  if (pick === 'gems') { const g = stepOf(view, GEM_STEPS); return p >= g.minPercent && n >= g.minCount && n < g.maxCount; }
  if (pick === 'acclaimed') { const a = stepOf(view, ACCLAIMED_STEPS); return p >= a.minPercent && n >= a.minCount; }
  // Games already judged are what the taste is made of, not finds.
  const tp = TASTE_PICKS[pick];
  if (tp) return Boolean(ctx) && !tp.judged(entry) && ctx.match(entry) > 0 && ctx.match(entry) >= ctx.cut;
  return true;
}

// Why a game is in the active pick: what the tile's hint says.
// ctx = tasteContext(…) for the taste picks; null for the others.
// → { pick, p, n, match?, like?: [titles], genres?: [keys], step? } or null without a pick.
// taste: explain by the taste even without a taste pick (the "taste match" sort).
export function pickReason(entry, view, ctx = null, taste = false) {
  const pick = pickOf(view);
  if (!PICKS.includes(pick) && !taste) return null;
  const { p, n } = reviewOf(entry);
  const out = { pick, p, n };
  // ctx (any taste) gives "similar to …" and shared genres, for every pick.
  if (ctx) {
    const x = ctx.explain(entry);
    if (TASTE_PICKS[pick] || taste) { out.match = Math.round(x.match * 100); out.parts = x.parts; }
    // "Similar to": the closest liked games (else the closest wishlist games).
    const like = (x.parts.find(p => p.key === 'like' && p.games?.length) || x.parts.find(p => p.key === 'wish' && p.games?.length))?.games || [];
    out.like = like.map(e => e.title);
    const mine = entryGenres(entry);
    out.genres = [...new Set(like.flatMap(e => [...entryGenres(e)]))].filter(g => mine.has(g)).slice(0, 3);
  }
  if (TASTE_PICKS[pick] || taste) return out;
  // The strictest step the game passes: with "show more" the loosest ones join in.
  const steps = pick === 'gems' ? GEM_STEPS : ACCLAIMED_STEPS;
  out.step = steps.find(s => p >= s.minPercent && n >= s.minCount && (!s.maxCount || n < s.maxCount)) || stepOf(view, steps);
  return out;
}

// "Ukrainian" filter: official and fan translations complement each other.
// any = official or fan; official / fan = that kind (the other may be there too); none = neither.
export const UA_KEYS = ['any', 'official', 'fan', 'none'];
export const UA_MARKS = ['uaOfficial', 'uaFanTranslation'];
export function uaMatches(entry, key) {
  const official = hasMark(entry, 'uaOfficial');
  const fan = hasMark(entry, 'uaFanTranslation');
  if (key === 'any') return official || fan;
  if (key === 'official') return official;
  if (key === 'fan') return fan;
  if (key === 'none') return !official && !fan;
  return true;
}

// Steam Deck category of a game, by DECK number (0 = Steam has not checked it).
export const DECK_KEYS = ['unknown', 'unsupported', 'playable', 'verified'];
export const deckKey = e => DECK_KEYS[e.steam?.deck || 0] || 'unknown';

// ---- Option groups of the filter panel ----------------------------------
// Each group is a list of options; within a group the chosen options add up
// ("RPG or roguelike" style: any of them), between groups they narrow.
// Keys are data (saved views, collections): labels may change, keys may not.
const DAY = 864e5;
export const OPTION_GROUPS = {
  scores: {
    none: e => !e.score,
    low: e => e.score > 0 && e.score < 7,
    mid: e => e.score >= 7 && e.score < 9,
    high: e => e.score >= 9,
  },
  hours: {
    never: e => !(e.playtimeMinutes > 0),
    short: e => e.playtimeMinutes > 0 && e.playtimeMinutes < 120,
    mid: e => e.playtimeMinutes >= 120 && e.playtimeMinutes < 1200,
    long: e => e.playtimeMinutes >= 1200,
  },
  decks: {
    verified: e => deckKey(e) === 'verified',
    playable: e => deckKey(e) === 'playable',
    unsupported: e => deckKey(e) === 'unsupported',
    unknown: e => deckKey(e) === 'unknown',
    liked: e => hasMark(e, 'deckLiked'),
  },
  uas: {
    official: e => uaMatches(e, 'official'),
    fan: e => uaMatches(e, 'fan'),
    none: e => uaMatches(e, 'none'),
  },
  years: {
    new: (e, now) => releasedAt(e) >= now - 730 * DAY && releasedAt(e) > 0,
    since2015: e => yearOf(e) >= 2015,
    before2010: e => yearOf(e) !== null && yearOf(e) < 2010,
    // No release date: Epic-only games, games without a Steam page, or store data not fetched yet.
    unknown: e => yearOf(e) === null,
  },
  pop: {
    niche: e => e.steam?.reviewCount > 0 && e.steam.reviewCount < 3000,
    popular: e => e.steam?.reviewCount >= 10000,
  },
};
export const ADDED_DAYS = [7, 30, 365];
const optionList = (v, g) => (Array.isArray(v[g]) ? v[g].filter(k => OPTION_GROUPS[g][k]) : []);
const inGroups = (e, v, now) => Object.keys(OPTION_GROUPS).every(g => {
  const on = optionList(v, g);
  return !on.length || on.some(k => OPTION_GROUPS[g][k](e, now));
});

// Views saved before the filter panel: the single Steam Deck / Ukrainian menus and
// the Deck / UA marks become options of the new groups (same games, cleaner panel).
export function normalizeView(view) {
  const v = { ...DEFAULT_VIEW, ...view };
  const decks = new Set(optionList(v, 'decks'));
  const uas = new Set(optionList(v, 'uas'));
  if (DECK_KEYS.includes(v.deck)) decks.add(v.deck);
  if (v.ua === 'any') { uas.add('official'); uas.add('fan'); } else if (UA_KEYS.includes(v.ua)) uas.add(v.ua);
  const marks = v.marks.filter(m => {
    if (m === 'deckLiked') { decks.add('liked'); return false; }
    if (m === 'uaOfficial') { uas.add('official'); return false; }
    if (m === 'uaFanTranslation') { uas.add('fan'); return false; }
    return true;
  });
  return { ...v, deck: 'all', ua: 'all', marks, decks: [...decks], uas: [...uas] };
}

// Lower-case text a game can be found by: title, note and genre names in the
// current language (so "стратегія" finds strategy games).
const haystack = e => [e.title, e.note, ...e.genres.map(genreName), ...e.genres].join(' ').toLowerCase();

// Shelves a game sits on: family games only on "family" (plus Epic if the
// person owns it there); own games on Steam and/or Epic, else "other".
export function entryShelves(e) {
  const out = [];
  if (e.family) out.push('family');
  // An Epic game found in the Steam store (steamAppId, for reviews) is still an Epic game.
  else if (e.source === 'steam' || (e.source !== 'epic' && e.steamAppId)) out.push('steam');
  if (e.source === 'epic' || e.epicApp) out.push('epic');
  if (!out.length) out.push('other');
  return out;
}

// Shelves a view shows. Views saved before shelves have `family` instead:
// hide = own games, with = own + family, only = family.
export function viewShelves(view) {
  const list = Array.isArray(view?.shelves) ? SHELVES.filter(x => view.shelves.includes(x)) : [];
  if (list.length) return list;
  if (view?.family === 'only') return ['family'];
  if (view?.family === 'with') return [...DEFAULT_SHELVES, 'family'];
  return [...DEFAULT_SHELVES];
}

export function matches(entry, view, ctx = null, now = Date.now()) {
  const v = { ...DEFAULT_VIEW, ...view };
  // Family and Epic games do not clutter the Steam list: shown only when asked.
  const shelves = viewShelves(v);
  if (!entryShelves(entry).some(x => shelves.includes(x))) return false;
  if (v.status !== 'all' && entry.status !== v.status) return false;
  if (PICKS.includes(pickOf(v)) && !pickMatches(entry, pickOf(v), ctx, v)) return false;
  if (MIN_REVIEWS.includes(v.minReview) && !reviewBand(entry, v.minReview)) return false;
  if (!inRanges(entry, v.ranges)) return false;
  if (v.favorite && !entry.favorite) return false;
  if (!inGroups(entry, v, now)) return false;
  if (ADDED_DAYS.includes(v.added) && !((entry.added || 0) >= now - v.added * DAY)) return false;
  if (v.both) { const sh = entryShelves(entry); if (!sh.includes('epic') || !sh.includes('steam')) return false; }
  if (v.source !== 'all' && entry.source !== v.source) return false;
  if (DECK_KEYS.includes(v.deck) && deckKey(entry) !== v.deck) return false;
  if (UA_KEYS.includes(v.ua) && !uaMatches(entry, v.ua)) return false;
  // All chosen genres / marks must be present (narrowing, like the examples).
  // A genre counts when the person picked it or the game's Steam tags say so (genres.js).
  if (v.genres.length) { const has = entryGenres(entry); if (v.genres.some(g => !has.has(g))) return false; }
  if (v.marks.some(m => MARKS.includes(m) && !hasMark(entry, m))) return false;
  const q = v.q.trim().toLowerCase();
  if (q && !q.split(/\s+/).every(word => haystack(entry).includes(word))) return false;
  return true;
}

export function visibleGames(entries, view) {
  const v = { ...DEFAULT_VIEW, ...view };
  const sort = SORTS.find(s => s.id === v.sort) || SORTS[0];
  const ctx = contextFor(entries, v);
  return entries.filter(e => !e.deleted && matches(e, v, ctx)).sort((a, b) => sort.cmp(a, b, v.dir || sort.defaultDir, ctx));
}

// Counts for the status chips: computed with every filter except status.
export function statusCounts(entries, view) {
  const rest = { ...DEFAULT_VIEW, ...view, status: 'all' };
  const ctx = contextFor(entries, rest);
  const counts = { all: 0 };
  for (const s of STATUSES) counts[s] = 0;
  for (const e of entries) {
    if (e.deleted || !matches(e, rest, ctx)) continue;
    counts.all++;
    counts[e.status]++;
  }
  return counts;
}

// Count for the shelf chips: every filter except the shelves themselves.
export function shelfCounts(entries, view) {
  const rest = { ...DEFAULT_VIEW, ...view, shelves: SHELVES };
  const ctx = contextFor(entries, rest);
  const counts = Object.fromEntries(SHELVES.map(x => [x, 0]));
  for (const e of entries) {
    if (e.deleted || !matches(e, rest, ctx)) continue;
    for (const x of entryShelves(e)) counts[x]++;
  }
  return counts;
}

// Turning one shelf on or off; the last one shown stays on.
export function toggleShelf(view, shelf) {
  const cur = viewShelves(view);
  const next = cur.includes(shelf) ? cur.filter(x => x !== shelf) : SHELVES.filter(x => x === shelf || cur.includes(x));
  return next.length ? next : cur;
}

// Store badges on covers: when Steam and Epic games are shown together.
export const showStoreBadges = view => { const s = viewShelves(view); return s.includes('steam') && s.includes('epic'); };

// Counts for the pick chips: what each would show with every other filter as it is.
export function pickCounts(entries, view) {
  const out = {};
  for (const k of PICKS) out[k] = visibleGames(entries, { ...view, pick: k, pickMore: k === view?.pick ? view.pickMore : 0, sort: 'title' }).length;
  return out;
}

// Count for the favourites chip: every filter except the favourite one itself.
export function favoriteCount(entries, view) {
  const rest = { ...DEFAULT_VIEW, ...view, favorite: true };
  const ctx = contextFor(entries, rest);
  return entries.filter(e => !e.deleted && matches(e, rest, ctx)).length;
}

export const isFiltered = view => {
  const v = { ...DEFAULT_VIEW, ...view };
  return Boolean(v.q.trim() || v.status !== 'all' || v.favorite || v.source !== 'all' || DECK_KEYS.includes(v.deck) || UA_KEYS.includes(v.ua) || v.genres.length || v.marks.length || PICKS.includes(pickOf(v)) || MIN_REVIEWS.includes(v.minReview) || Object.keys(sanitizeRanges(v.ranges)).length > 0
    || Object.keys(OPTION_GROUPS).some(g => optionList(v, g).length) || ADDED_DAYS.includes(v.added) || v.both);
};

// Counts for the options of one group (or of "added" / "both"): what the list
// would show with that option alone in its group and every other filter as it is.
// One taste context for all (the current one), so a panel full of counts stays cheap.
export function optionCounts(entries, view, now = Date.now()) {
  const v = { ...DEFAULT_VIEW, ...view };
  const ctx = contextFor(entries, v);
  const live = entries.filter(e => !e.deleted);
  const count = patch => { const w = { ...v, ...patch }; return live.filter(e => matches(e, w, ctx, now)).length; };
  const out = {};
  for (const g of Object.keys(OPTION_GROUPS)) {
    out[g] = {};
    for (const k of Object.keys(OPTION_GROUPS[g])) out[g][k] = count({ [g]: [k] });
  }
  out.added = Object.fromEntries(ADDED_DAYS.map(d => [d, count({ added: d })]));
  out.both = count({ both: true });
  out.minReview = Object.fromEntries(MIN_REVIEWS.map(n => [n, count({ minReview: n })]));
  return out;
}
