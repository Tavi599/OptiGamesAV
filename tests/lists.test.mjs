import { test } from 'node:test';
import assert from 'node:assert/strict';
import { priorityList, priorityPlace, priorityPatches, sanitizeCollection, sanitizeCollections, collectionView, newCollectionId } from '../js/lists.js';
import { sanitize, makeBackup, readBackup } from '../js/logic.js';

const games = [
  { id: 'steam:1', title: 'A', priority: 2 },
  { id: 'steam:2', title: 'B', priority: 1 },
  { id: 'steam:3', title: 'C' },
  { id: 'steam:4', title: 'D', priority: 7 },
].map(sanitize);
const apply = (list, patches) => list.map(e => ({ ...e, ...(patches.find(p => p.id === e.id) || {}) }));
const order = list => priorityList(list).map(e => e.title);

test('priority queue is ordered by number and skips others', () => {
  assert.deepEqual(order(games), ['B', 'A', 'D']);
  assert.equal(priorityPlace(games, 'steam:4'), 3);
  assert.equal(priorityPlace(games, 'steam:3'), 0);
});

test('add, move and remove renumber 1..n and touch only what changed', () => {
  let p = priorityPatches(games, 'steam:3', 'add');
  assert.deepEqual(p, [{ id: 'steam:4', priority: 3 }, { id: 'steam:3', priority: 4 }]);
  let list = apply(games, p);
  assert.deepEqual(order(list), ['B', 'A', 'D', 'C']);
  list = apply(list, priorityPatches(list, 'steam:3', 'top'));
  assert.deepEqual(order(list), ['C', 'B', 'A', 'D']);
  list = apply(list, priorityPatches(list, 'steam:1', 'up'));
  assert.deepEqual(order(list), ['C', 'A', 'B', 'D']);
  list = apply(list, priorityPatches(list, 'steam:1', 'down'));
  assert.deepEqual(order(list), ['C', 'B', 'A', 'D']);
  p = priorityPatches(list, 'steam:2', 'remove');
  assert.ok(p.some(x => x.id === 'steam:2' && x.priority === 0));
  list = apply(list, p);
  assert.deepEqual(order(list), ['C', 'A', 'D']);
  assert.deepEqual(priorityPatches(list, 'steam:3', 'up'), []);
  assert.deepEqual(priorityPatches(list, 'steam:2', 'remove'), []);
});

test('priority survives sanitize only as a positive integer', () => {
  assert.equal(sanitize({ id: 'steam:9', title: 'X', priority: -1 }).priority, 0);
  assert.equal(sanitize({ id: 'steam:9', title: 'X', priority: '3' }).priority, 0);
  assert.equal(sanitize({ id: 'steam:9', title: 'X', priority: 3 }).priority, 3);
});

test('collections keep a name and filters, nothing else', () => {
  const c = sanitizeCollection({ id: 'cabc12345', name: '  Co-op  ', view: { genres: ['coop'], favorite: true, evil: 1, dir: 1 } });
  assert.equal(c.name, 'Co-op');
  assert.deepEqual(c.view.genres, ['coop']);
  assert.equal(c.view.favorite, true);
  assert.equal(c.view.status, 'all');
  assert.equal('evil' in c.view, false);
  assert.equal(sanitizeCollection({ id: 'x', name: 'a' }), null);
  assert.equal(sanitizeCollection({ id: 'cabc12345', name: '  ' }), null);
  assert.equal(sanitizeCollections([c, null, { id: 'bad' }]).length, 1);
  assert.match(newCollectionId(), /^c[a-z0-9]{8}$/);
  assert.deepEqual(Object.keys(collectionView({})).sort(), ['added', 'both', 'deck', 'decks', 'dir', 'family', 'favorite', 'genres', 'hours', 'marks', 'minReview', 'pick', 'pop', 'q', 'ranges', 'scores', 'shelves', 'sort', 'source', 'status', 'ua', 'uas', 'years']);
  assert.deepEqual(collectionView({ family: 'only' }).shelves, ['family']);
  assert.equal(collectionView({ shelves: ['steam', 'family'] }).family, 'with');
  const f = sanitizeCollection({ id: 'cabc12345', name: 'Deck', view: { decks: ['verified', 'bogus'], added: 30, both: true, hours: 'x' } });
  assert.deepEqual(f.view.decks, ['verified']);
  assert.equal(f.view.added, 30);
  assert.equal(f.view.both, true);
  assert.deepEqual(f.view.hours, []);
});

test('backup carries collections and old backups still load', () => {
  const b = makeBackup(games, 1, [{ id: 'cabc12345', name: 'x', view: {} }]);
  assert.equal(b.collections.length, 1);
  assert.equal(readBackup(JSON.parse(JSON.stringify(b))).length, 4);
  assert.equal(readBackup({ app: 'optigames-auto-vault', version: 2, entries: [{ id: 'steam:5', title: 'Old' }] })[0].priority, 0);
});

test('hand-made lists: picked games in order, toggled by tap, kept through sanitize', async () => {
  const { sanitizeCollection, collectionGames, toggleInList, isHandList } = await import('../js/lists.js');
  const c = sanitizeCollection({ id: 'cabcd1', name: 'Мій', ids: ['steam:2', 'steam:1', 'steam:2', 5] });
  assert.deepEqual(c.ids, ['steam:2', 'steam:1']);
  assert.equal(isHandList(c), true);
  assert.equal(isHandList(sanitizeCollection({ id: 'cabcd2', name: 'Фільтри', view: {} })), false);
  const entries = [{ id: 'steam:1', title: 'A' }, { id: 'steam:2', title: 'B' }, { id: 'steam:3', deleted: true }];
  assert.deepEqual(collectionGames(entries, c).map(e => e.title), ['B', 'A']);
  const more = toggleInList(toggleInList(c, 'steam:3'), 'steam:2');
  assert.deepEqual(more.ids, ['steam:1', 'steam:3']);
  assert.deepEqual(collectionGames(entries, more).map(e => e.title), ['A']);
});
