// Filter and sort registry. A new sort or filter is one object here; the
// library toolbar picks it up by itself. Pure: entries and view come in as
// arguments. Covered by tests/filters.test.mjs.
import { STATUSES, MARKS, SHELVES, DEFAULT_SHELVES } from './schema.js';
import { genreName } from './i18n.js';
import { hasMark } from './logic.js';
import { tasteWeights, tagMatch } from './recs.js';

const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true });
// Empty values (no score, never played) always go last, whatever the direction.
const numeric = (field, get = (e, f) => e[f]) => (a, b, dir, ctx) => {
  const x = get(a, field, ctx) || 0, y = get(b, field, ctx) || 0;
  if (!x && !y) return byTitle(a, b);
  if (!x) return 1;
  if (!y) return -1;
  return (x - y) * dir || byTitle(a, b);
};

export const SORTS = [
  { id: 'score', defaultDir: -1, cmp: numeric('score') },
  { id: 'title', defaultDir: 1, cmp: (a, b, dir) => byTitle(a, b) * dir },
  { id: 'playtime', defaultDir: -1, cmp: numeric('playtimeMinutes') },
  { id: 'lastPlayed', defaultDir: -1, cmp: numeric('lastPlayed') },
  { id: 'added', defaultDir: -1, cmp: numeric('added') },
  { id: 'updated', defaultDir: -1, cmp: numeric('updated') },
  { id: 'review', defaultDir: -1, cmp: numeric('reviewPercent', (e, f) => e.steam?.[f]) },
  // How close the game's Steam tags are to the person's taste (as on the Recommendations tab).
  { id: 'match', defaultDir: -1, taste: true, cmp: numeric('match', (e, f, ctx) => ctx?.match(e)) },
  // Verified → playable → unsupported; not checked by Steam goes last.
  { id: 'deck', defaultDir: -1, cmp: numeric('deck', (e, f) => e.steam?.[f]) },
  { id: 'status', defaultDir: 1, cmp: (a, b, dir) =>
    (STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status)) * dir || byTitle(a, b) },
];

export const DEFAULT_VIEW = { q: '', status: 'all', favorite: false, genres: [], marks: [], source: 'all', deck: 'all', ua: 'all', family: 'hide', pick: 'all', minReview: 0, sort: 'score', dir: -1 };

// Ready-made picks for finding something to play among many unknown games
// (e.g. a big Epic library), by Steam reviews and the person's taste.
//  - taste: the fifth of the games closest to the person's taste (Steam tags);
//  - gems: well liked by few players ("hidden gems");
//  - acclaimed: loved by very many players.
export const PICKS = ['taste', 'gems', 'acclaimed'];
export const MIN_REVIEWS = [70, 80, 90];
export const GEM = { minPercent: 85, minCount: 50, maxCount: 3000 };
export const ACCLAIMED = { minPercent: 90, minCount: 10000 };
const TASTE_SHARE = 0.2;
const reviewOf = e => ({ p: e.steam?.reviewPercent || 0, n: e.steam?.reviewCount || 0 });

// What the taste pick and the "match" sort need, computed once per list.
export function tasteContext(entries) {
  const weights = tasteWeights(entries);
  const memo = new Map();
  const match = e => {
    if (!memo.has(e.id)) memo.set(e.id, weights.size ? tagMatch(e.steam?.tagIds, weights) : 0);
    return memo.get(e.id);
  };
  const scores = entries.filter(e => !e.deleted && e.steam?.tagIds?.length).map(match).filter(x => x > 0).sort((a, b) => b - a);
  const cut = scores.length ? scores[Math.max(0, Math.ceil(scores.length * TASTE_SHARE) - 1)] : Infinity;
  return { match, cut };
}
const needsTaste = v => v.pick === 'taste' || SORTS.find(s => s.id === v.sort)?.taste;
const contextFor = (entries, v) => (needsTaste(v) ? tasteContext(entries) : null);

export function pickMatches(entry, pick, ctx) {
  const { p, n } = reviewOf(entry);
  if (pick === 'gems') return p >= GEM.minPercent && n >= GEM.minCount && n < GEM.maxCount;
  if (pick === 'acclaimed') return p >= ACCLAIMED.minPercent && n >= ACCLAIMED.minCount;
  // Games already judged (scored or favourite) are what taste is made of, not finds.
  if (pick === 'taste') return Boolean(ctx) && !entry.score && !entry.favorite && ctx.match(entry) > 0 && ctx.match(entry) >= ctx.cut;
  return true;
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

export function matches(entry, view, ctx = null) {
  const v = { ...DEFAULT_VIEW, ...view };
  // Family and Epic games do not clutter the Steam list: shown only when asked.
  const shelves = viewShelves(v);
  if (!entryShelves(entry).some(x => shelves.includes(x))) return false;
  if (v.status !== 'all' && entry.status !== v.status) return false;
  if (PICKS.includes(v.pick) && !pickMatches(entry, v.pick, ctx)) return false;
  if (MIN_REVIEWS.includes(v.minReview) && (entry.steam?.reviewPercent || 0) < v.minReview) return false;
  if (v.favorite && !entry.favorite) return false;
  if (v.source !== 'all' && entry.source !== v.source) return false;
  if (DECK_KEYS.includes(v.deck) && deckKey(entry) !== v.deck) return false;
  if (UA_KEYS.includes(v.ua) && !uaMatches(entry, v.ua)) return false;
  // All chosen genres / marks must be present (narrowing, like the examples).
  if (v.genres.some(g => !entry.genres.includes(g))) return false;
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

// Count for the favourites chip: every filter except the favourite one itself.
export function favoriteCount(entries, view) {
  const rest = { ...DEFAULT_VIEW, ...view, favorite: true };
  const ctx = contextFor(entries, rest);
  return entries.filter(e => !e.deleted && matches(e, rest, ctx)).length;
}

export const isFiltered = view => {
  const v = { ...DEFAULT_VIEW, ...view };
  return Boolean(v.q.trim() || v.status !== 'all' || v.favorite || v.source !== 'all' || DECK_KEYS.includes(v.deck) || UA_KEYS.includes(v.ua) || v.genres.length || v.marks.length || PICKS.includes(v.pick) || MIN_REVIEWS.includes(v.minReview));
};
