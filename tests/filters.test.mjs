import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visibleGames, statusCounts, favoriteCount, isFiltered, SORTS } from '../js/filters.js';
import { sanitize } from '../js/logic.js';
import { setLang } from '../js/i18n.js';
import { SHELVES } from '../js/schema.js';
const ALL = SHELVES;

const games = [
  { id: 'steam:1', title: 'Hades', status: 'playing', score: 9.5, genres: ['roguelike', 'action'], deckLiked: true, playtimeMinutes: 3000, added: 3 },
  { id: 'steam:2', title: 'Anno 1800', status: 'planned', genres: ['strategy', 'cityBuilder'], uaOfficial: true, added: 2 },
  { id: 'custom:epic1', source: 'epic', title: 'Alan Wake 2', status: 'dropped', score: 7, genres: ['horror'], uaFanTranslation: true, note: 'too dark', added: 1 },
  { id: 'steam:3', deleted: true, updated: 1 },
].map(sanitize);

const titles = list => list.map(e => e.title);

test('sort by score puts unscored games last in both directions', () => {
  assert.deepEqual(titles(visibleGames(games, { shelves: ALL, sort: 'score', dir: -1 })), ['Hades', 'Alan Wake 2', 'Anno 1800']);
  assert.deepEqual(titles(visibleGames(games, { shelves: ALL, sort: 'score', dir: 1 })), ['Alan Wake 2', 'Hades', 'Anno 1800']);
});

test('sort by title', () => {
  assert.deepEqual(titles(visibleGames(games, { shelves: ALL, sort: 'title', dir: 1 })), ['Alan Wake 2', 'Anno 1800', 'Hades']);
});

test('every sort works and skips deleted entries', () => {
  for (const s of SORTS) assert.equal(visibleGames(games, { shelves: ALL, sort: s.id, dir: s.defaultDir }).length, 3);
});

test('filters: status, marks, genres, store', () => {
  assert.deepEqual(titles(visibleGames(games, { shelves: ALL, status: 'planned' })), ['Anno 1800']);
  assert.deepEqual(titles(visibleGames(games, { shelves: ALL, marks: ['deckLiked'] })), ['Hades']);
  assert.deepEqual(titles(visibleGames(games, { shelves: ALL, marks: ['uaOfficial', 'deckLiked'] })), []);
  assert.deepEqual(titles(visibleGames(games, { shelves: ALL, genres: ['strategy'] })), ['Anno 1800']);
  assert.deepEqual(titles(visibleGames(games, { shelves: ALL, source: 'epic' })), ['Alan Wake 2']);
});

test('search finds title, note and translated genre names', () => {
  setLang('uk');
  assert.deepEqual(titles(visibleGames(games, { shelves: ALL, q: 'стратег' })), ['Anno 1800']);
  assert.deepEqual(titles(visibleGames(games, { shelves: ALL, q: 'dark' })), ['Alan Wake 2']);
  assert.deepEqual(titles(visibleGames(games, { shelves: ALL, q: 'hades rogue' })), ['Hades']);
  setLang('en');
});

test('status counts ignore the status filter itself', () => {
  assert.deepEqual(statusCounts(games, { shelves: ALL, status: 'planned' }), { all: 3, playing: 1, planned: 1, considering: 0, completed: 0, dropped: 1 });
  assert.deepEqual(statusCounts(games, { shelves: ALL, marks: ['deckLiked'] }), { all: 1, playing: 1, planned: 0, considering: 0, completed: 0, dropped: 0 });
});

test('isFiltered', () => {
  assert.equal(isFiltered({}), false);
  assert.equal(isFiltered({ q: '  ' }), false);
  assert.equal(isFiltered({ genres: ['rpg'] }), true);
});

test('official Ukrainian from Steam counts as the mark; review sort', () => {
  const list = [
    sanitize({ id: 'steam:10', title: 'A', steam: { uaOfficial: true, reviewPercent: 80 } }),
    sanitize({ id: 'steam:11', title: 'B', steam: { reviewPercent: 95 } }),
    sanitize({ id: 'steam:12', title: 'C' }),
  ];
  assert.deepEqual(titles(visibleGames(list, { shelves: ALL, marks: ['uaOfficial'] })), ['A']);
  assert.deepEqual(titles(visibleGames(list, { shelves: ALL, sort: 'review', dir: -1 })), ['B', 'A', 'C']);
});

test('favorite is a separate flag: filters on top of any status', () => {
  const list = [
    { id: 'steam:10', title: 'A', status: 'dropped', favorite: true },
    { id: 'steam:11', title: 'B', status: 'playing', favorite: true },
    { id: 'steam:12', title: 'C', status: 'playing' },
  ].map(sanitize);
  assert.equal(list[2].favorite, false);
  assert.deepEqual(titles(visibleGames(list, { shelves: ALL, favorite: true, sort: 'title', dir: 1 })), ['A', 'B']);
  assert.deepEqual(titles(visibleGames(list, { shelves: ALL, favorite: true, status: 'playing' })), ['B']);
  assert.equal(favoriteCount(list, { shelves: ALL, status: 'playing' }), 1);
  assert.equal(favoriteCount(list, { shelves: ALL }), 2);
  assert.equal(isFiltered({ favorite: true }), true);
});

test('Steam Deck: filter by category and sort verified first', () => {
  const list = [
    { id: 'steam:11', title: 'A', steam: { deck: 2 } },
    { id: 'steam:12', title: 'B', steam: { deck: 3 } },
    { id: 'steam:13', title: 'C' },
    { id: 'steam:14', title: 'D', steam: { deck: 1 } },
  ].map(sanitize);
  assert.deepEqual(visibleGames(list, { shelves: ALL, deck: 'verified' }).map(e => e.title), ['B']);
  assert.deepEqual(visibleGames(list, { shelves: ALL, deck: 'unknown' }).map(e => e.title), ['C']);
  assert.deepEqual(visibleGames(list, { shelves: ALL, sort: 'deck', dir: -1 }).map(e => e.title), ['B', 'A', 'D', 'C']);
  assert.equal(isFiltered({ deck: 'playable' }), true);
  assert.equal(isFiltered({ deck: 'all' }), false);
});
