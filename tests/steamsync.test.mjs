import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoStatus, planSync, idsNeedingItems, DAY } from '../js/steamsync.js';
import { sanitize } from '../js/logic.js';

const NOW = Date.UTC(2026, 11, 12);

test('autoStatus follows the agreed rules', () => {
  assert.equal(autoStatus({ playtimeMinutes: 0 }, NOW), 'planned');
  assert.equal(autoStatus({ playtimeMinutes: 0, family: true }, NOW), 'considering');
  assert.equal(autoStatus({ playtimeMinutes: 600, lastPlayed: NOW - 10 * DAY }, NOW), 'playing');
  assert.equal(autoStatus({ playtimeMinutes: 600, lastPlayed: NOW - 120 * DAY }, NOW), 'dropped');
  assert.equal(autoStatus({ playtimeMinutes: 600, lastPlayed: 0 }, NOW), 'dropped');
  assert.equal(autoStatus({ playtimeMinutes: 30, lastPlayed: NOW - 200 * DAY }, NOW), 'planned');
  assert.equal(autoStatus({ playtimeMinutes: 30, lastPlayed: NOW - 2 * DAY }, NOW), 'playing');
});

const owned = [
  { appId: 620, name: 'Portal 2', playtimeMinutes: 900, lastPlayed: NOW - 400 * DAY },
  { appId: 1145360, name: 'Hades', playtimeMinutes: 3000, lastPlayed: NOW - DAY },
  { appId: 413150, name: 'Stardew Valley', playtimeMinutes: 0, lastPlayed: 0 },
  { appId: 999, name: 'Removed', playtimeMinutes: 5, lastPlayed: 0 },
];
const items = {
  413150: { appId: 413150, name: 'Stardew Valley', genres: ['simulation', 'casual'], tagIds: [599], deck: 3,
    uaOfficial: true, uaAudio: false, reviewPercent: 98, reviewCount: 700000, reviewScore: 9, developers: ['ConcernedApe'] },
};

test('planSync adds new games with automatic status and Steam data', () => {
  const entries = [
    sanitize({ id: 'steam:620', title: 'Portal 2', status: 'playing', score: 10, updated: 1 }),
    sanitize({ id: 'steam:1145360', title: 'Hades', status: 'planned', statusAuto: true, playtimeMinutes: 100, updated: 1 }),
    { id: 'steam:999', deleted: true, updated: 1 },
  ];
  const { add, meta } = planSync(entries, owned, items, NOW);
  assert.deepEqual(add.map(a => a.id), ['steam:413150']);
  const sv = sanitize({ ...add[0], updated: NOW });
  assert.equal(sv.status, 'planned');
  assert.equal(sv.statusAuto, true);
  assert.deepEqual(sv.genres, ['simulation', 'casual']);
  assert.equal(sv.steam.deck, 3);
  assert.equal(sv.steam.uaOfficial, true);

  const byId = Object.fromEntries(meta.map(m => [m.id, m.patch]));
  // Portal 2: status set by hand stays, hours update.
  assert.equal(byId['steam:620'].status, undefined);
  assert.equal(byId['steam:620'].playtimeMinutes, 900);
  // Hades: automatic status follows activity.
  assert.equal(byId['steam:1145360'].status, 'playing');
  // Deleted game is not brought back.
  assert.equal(byId['steam:999'], undefined);
});

test('planSync does nothing when nothing changed', () => {
  const entries = [sanitize({ id: 'steam:620', title: 'Portal 2', status: 'dropped', statusAuto: true,
    playtimeMinutes: 900, lastPlayed: NOW - 400 * DAY, updated: 1 })];
  const { add, meta } = planSync(entries, owned.slice(0, 1), {}, NOW);
  assert.equal(add.length, 0);
  assert.equal(meta.length, 0);
});

test('genres from Steam only fill an empty list', () => {
  const entries = [
    sanitize({ id: 'steam:413150', title: 'SV', genres: ['rpg'], updated: 1 }),
  ];
  const { meta } = planSync(entries, [owned[2]], items, NOW);
  assert.equal(meta[0].patch.genres, undefined);
  assert.ok(meta[0].patch.steam);
});

test('idsNeedingItems: new, never fetched or older than a week', () => {
  const entries = [
    sanitize({ id: 'steam:620', title: 'P', steam: { deck: 3, cover: '', released: 0 }, metaAt: NOW - DAY, updated: 1 }),
    sanitize({ id: 'steam:1145360', title: 'H', steam: { deck: 3, cover: '', released: 0 }, metaAt: NOW - 30 * DAY, updated: 1 }),
    { id: 'steam:999', deleted: true, updated: 1 },
  ];
  assert.deepEqual(idsNeedingItems(entries, owned, NOW), [1145360, 413150]);
  // Fresh data saved before covers were asked for is fetched once more.
  entries[0] = sanitize({ id: 'steam:620', title: 'P', steam: { deck: 3 }, metaAt: NOW - DAY, updated: 1 });
  assert.deepEqual(idsNeedingItems(entries, owned, NOW), [620, 1145360, 413150]);
});

test('"completed" is never set by Steam and a completed game keeps it', () => {
  for (const g of [{ playtimeMinutes: 0 }, { playtimeMinutes: 0, family: true }, { playtimeMinutes: 6000, lastPlayed: NOW - 400 * DAY }, { playtimeMinutes: 60, lastPlayed: NOW }]) {
    assert.notEqual(autoStatus(g, NOW), 'completed');
  }
  const entries = [sanitize({ id: 'steam:620', title: 'Portal 2', status: 'completed', statusAuto: false, playtimeMinutes: 10, updated: 1 })];
  assert.equal(entries[0].status, 'completed');
  const { meta } = planSync(entries, owned.slice(0, 1), {}, NOW);
  assert.equal(meta[0]?.patch.status, undefined);
});
