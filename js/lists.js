// Personal lists on top of the library: the priority queue ("what to play
// next", ordered by hand) and collections (saved sets of filters). Pure: no
// DOM, no storage. Covered by tests/lists.test.mjs.
import { DEFAULT_VIEW, viewShelves, sanitizeRanges, OPTION_GROUPS, ADDED_DAYS, visibleGames } from './filters.js';

// ---- Priority queue -------------------------------------------------------
// An entry is in the queue when `priority` > 0; smaller number = play sooner.

export const priorityList = entries =>
  entries.filter(e => !e.deleted && e.priority > 0)
    .sort((a, b) => a.priority - b.priority || a.title.localeCompare(b.title));

// Position in the queue (1-based) or 0.
export const priorityPlace = (entries, id) => priorityList(entries).findIndex(e => e.id === id) + 1;

// What to save after an action on the queue: [{ id, priority }] only for the
// entries whose number changes. Numbers are rewritten as 1..n each time, so
// gaps never pile up. Actions: add (to the end), remove, up, down, top.
export function priorityPatches(entries, id, action) {
  const ids = priorityList(entries).map(e => e.id);
  const at = ids.indexOf(id);
  const next = ids.slice();
  if (action === 'add') { if (at < 0) next.push(id); }
  else if (at < 0) return [];
  else if (action === 'remove') next.splice(at, 1);
  else if (action === 'up' && at > 0) [next[at - 1], next[at]] = [next[at], next[at - 1]];
  else if (action === 'down' && at < next.length - 1) [next[at + 1], next[at]] = [next[at], next[at + 1]];
  else if (action === 'top') { next.splice(at, 1); next.unshift(id); }
  const want = new Map(next.map((x, i) => [x, i + 1]));
  if (action === 'remove') want.set(id, 0);
  const byId = new Map(entries.map(e => [e.id, e]));
  return [...want].filter(([x, p]) => (byId.get(x)?.priority || 0) !== p).map(([x, p]) => ({ id: x, priority: p }));
}

// ---- Collections ------------------------------------------------------------
// A collection is a name plus the library filters it stands for, e.g.
// "Co-op to finish" = favourite + planned + genre co-op. It holds no games:
// new games that fit appear in it by themselves.

export const COLLECTION_KEYS = ['q', 'status', 'favorite', 'genres', 'marks', 'source', 'deck', 'ua', 'family', 'shelves', 'pick', 'minReview', 'ranges', 'sort', 'dir', 'scores', 'hours', 'added', 'decks', 'uas', 'years', 'pop', 'both'];
const NAME_MAX = 60;
export const MAX_COLLECTIONS = 50;

export function collectionView(view) {
  const v = { ...DEFAULT_VIEW, ...(view || {}) };
  const out = {};
  for (const k of COLLECTION_KEYS) out[k] = Array.isArray(v[k]) ? [...v[k]] : v[k];
  out.ranges = sanitizeRanges(v.ranges);
  // Shelves replace the old `family` switch; `family` is still written for older copies of the app.
  out.shelves = viewShelves(v);
  out.family = !out.shelves.includes('family') ? 'hide' : out.shelves.length === 1 ? 'only' : 'with';
  return out;
}

export function sanitizeCollection(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '');
  const name = String(raw.name || '').trim().slice(0, NAME_MAX);
  if (!/^c[a-z0-9]{4,20}$/.test(id) || !name) return null;
  const v = raw.view && typeof raw.view === 'object' ? raw.view : {};
  const view = collectionView({
    q: typeof v.q === 'string' ? v.q.slice(0, 200) : '',
    status: typeof v.status === 'string' ? v.status : 'all',
    favorite: v.favorite === true,
    genres: Array.isArray(v.genres) ? v.genres.filter(x => typeof x === 'string').slice(0, 20) : [],
    marks: Array.isArray(v.marks) ? v.marks.filter(x => typeof x === 'string').slice(0, 10) : [],
    source: typeof v.source === 'string' ? v.source : 'all',
    deck: typeof v.deck === 'string' ? v.deck : 'all',
    ua: typeof v.ua === 'string' ? v.ua : 'all',
    family: typeof v.family === 'string' ? v.family : 'hide',
    pick: typeof v.pick === 'string' ? v.pick : 'all',
    minReview: Number.isInteger(v.minReview) ? v.minReview : 0,
    ranges: sanitizeRanges(v.ranges),
    shelves: Array.isArray(v.shelves) ? v.shelves.filter(x => typeof x === 'string').slice(0, 10) : undefined,
    sort: typeof v.sort === 'string' ? v.sort : DEFAULT_VIEW.sort,
    dir: v.dir === 1 ? 1 : -1,
    ...Object.fromEntries(Object.keys(OPTION_GROUPS).map(g => [g, Array.isArray(v[g]) ? v[g].filter(k => typeof k === 'string' && OPTION_GROUPS[g][k]) : []])),
    added: ADDED_DAYS.includes(v.added) ? v.added : 0,
    both: v.both === true,
  });
  // A hand-made list: the games picked one by one (in the order added); its view is not used.
  if (Array.isArray(raw.ids)) {
    const ids = [...new Set(raw.ids.filter(x => typeof x === 'string' && x.length < 200))].slice(0, LIST_MAX);
    return { id, name, view, ids };
  }
  return { id, name, view };
}

export const LIST_MAX = 2000;
export const isHandList = c => Array.isArray(c?.ids);

// Games of a collection: a hand-made list in its order, else its saved filters.
export function collectionGames(entries, c) {
  if (!isHandList(c)) return visibleGames(entries, c.view);
  const byId = new Map(entries.filter(e => !e.deleted).map(e => [e.id, e]));
  return c.ids.map(id => byId.get(id)).filter(Boolean);
}

// Adds the game to a hand-made list, or takes it out when it is there.
export function toggleInList(c, gameId) {
  if (!isHandList(c)) return c;
  const ids = c.ids.includes(gameId) ? c.ids.filter(x => x !== gameId) : [...c.ids, gameId].slice(0, LIST_MAX);
  return { ...c, ids };
}

export const sanitizeCollections = list =>
  (Array.isArray(list) ? list : []).map(sanitizeCollection).filter(Boolean).slice(0, MAX_COLLECTIONS);

export const newCollectionId = (rand = Math.random) => 'c' + Math.floor(rand() * 36 ** 8).toString(36).padStart(8, '0');
