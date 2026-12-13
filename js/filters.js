// Filter and sort registry. A new sort or filter is one object here; the
// library toolbar picks it up by itself. Pure: entries and view come in as
// arguments. Covered by tests/filters.test.mjs.
import { STATUSES, MARKS, SHELVES, DEFAULT_SHELVES } from './schema.js';
import { genreName } from './i18n.js';
import { hasMark } from './logic.js';

const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true });
// Empty values (no score, never played) always go last, whatever the direction.
const numeric = (field, get = (e, f) => e[f]) => (a, b, dir) => {
  const x = get(a, field) || 0, y = get(b, field) || 0;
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
  // Verified → playable → unsupported; not checked by Steam goes last.
  { id: 'deck', defaultDir: -1, cmp: numeric('deck', (e, f) => e.steam?.[f]) },
  { id: 'status', defaultDir: 1, cmp: (a, b, dir) =>
    (STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status)) * dir || byTitle(a, b) },
];

export const DEFAULT_VIEW = { q: '', status: 'all', favorite: false, genres: [], marks: [], source: 'all', deck: 'all', ua: 'all', family: 'hide', sort: 'score', dir: -1 };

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
  else if (e.source === 'steam' || e.steamAppId) out.push('steam');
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

export function matches(entry, view) {
  const v = { ...DEFAULT_VIEW, ...view };
  // Family and Epic games do not clutter the Steam list: shown only when asked.
  const shelves = viewShelves(v);
  if (!entryShelves(entry).some(x => shelves.includes(x))) return false;
  if (v.status !== 'all' && entry.status !== v.status) return false;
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
  return entries.filter(e => !e.deleted && matches(e, v)).sort((a, b) => sort.cmp(a, b, v.dir || sort.defaultDir));
}

// Counts for the status chips: computed with every filter except status.
export function statusCounts(entries, view) {
  const rest = { ...DEFAULT_VIEW, ...view, status: 'all' };
  const counts = { all: 0 };
  for (const s of STATUSES) counts[s] = 0;
  for (const e of entries) {
    if (e.deleted || !matches(e, rest)) continue;
    counts.all++;
    counts[e.status]++;
  }
  return counts;
}

// Count for the shelf chips: every filter except the shelves themselves.
export function shelfCounts(entries, view) {
  const rest = { ...DEFAULT_VIEW, ...view, shelves: SHELVES };
  const counts = Object.fromEntries(SHELVES.map(x => [x, 0]));
  for (const e of entries) {
    if (e.deleted || !matches(e, rest)) continue;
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
  return entries.filter(e => !e.deleted && matches(e, rest)).length;
}

export const isFiltered = view => {
  const v = { ...DEFAULT_VIEW, ...view };
  return Boolean(v.q.trim() || v.status !== 'all' || v.favorite || v.source !== 'all' || DECK_KEYS.includes(v.deck) || UA_KEYS.includes(v.ua) || v.genres.length || v.marks.length);
};
