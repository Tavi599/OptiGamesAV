import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entryGenres, genreGroups, TAG_GENRES, GENRE_GROUPS } from '../js/genres.js';
import { GENRES } from '../js/schema.js';
import { GENRE_NAMES, GENRE_GROUP_NAMES } from '../js/i18n.js';
import { visibleGames } from '../js/filters.js';
import { sanitize } from '../js/logic.js';

test('every genre sits in exactly one group; every group and genre has a name', () => {
  const keys = GENRE_GROUPS.flatMap(g => g.keys);
  assert.equal(new Set(keys).size, keys.length);
  assert.deepEqual([...keys].sort(), [...GENRES].sort());
  assert.deepEqual(genreGroups().flatMap(g => g.keys).sort(), [...GENRES].sort());
  for (const g of GENRE_GROUPS) assert.ok(GENRE_GROUP_NAMES[g.id]?.length === 2, g.id);
  for (const tag of Object.keys(TAG_GENRES)) for (const k of TAG_GENRES[tag]) assert.ok(GENRE_NAMES[k], k);
});

test('genres come from picks and from the strongest Steam tags', () => {
  // 3843 Online Co-Op → online + coop; 128 Massively Multiplayer → online + multiplayer.
  const e = sanitize({ id: 'steam:1', title: 'X', genres: ['rpg'], steam: { tagIds: [3843, 128] } });
  assert.deepEqual([...entryGenres(e)].sort(), ['coop', 'multiplayer', 'online', 'rpg']);
  const list = [e, sanitize({ id: 'steam:2', title: 'Y', genres: ['online'] }), sanitize({ id: 'steam:3', title: 'Z' })];
  assert.deepEqual(visibleGames(list, { genres: ['online'], sort: 'title', dir: 1 }).map(x => x.title), ['X', 'Y']);
});
