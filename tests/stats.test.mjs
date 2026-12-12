import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeStats, statGames } from '../js/stats.js';
import { sanitize } from '../js/logic.js';

const games = [
  { id: 'steam:1', title: 'Hades', status: 'playing', score: 9.5, favorite: true, genres: ['roguelike', 'action'], playtimeMinutes: 3000, steam: { deck: 3 } },
  { id: 'steam:2', title: 'Anno 1800', status: 'planned', genres: ['strategy'], uaOfficial: true, priority: 1 },
  { id: 'custom:epic1', source: 'epic', title: 'Alan Wake 2', status: 'dropped', score: 7, genres: ['action'], playtimeMinutes: 600 },
  { id: 'steam:4', title: 'Portal 2', status: 'considering', score: 8, family: true, genres: ['puzzle'], playtimeMinutes: 120, steam: { deck: 3, uaOfficial: true } },
  { id: 'steam:3', deleted: true, updated: 1 },
].map(sanitize);

test('own games only by default; family on request; deleted never', () => {
  assert.deepEqual(statGames(games).map(e => e.id), ['steam:1', 'steam:2', 'custom:epic1']);
  assert.equal(statGames(games, true).length, 4);
});

test('totals, statuses, scores', () => {
  const s = computeStats(statGames(games));
  assert.equal(s.total, 3);
  assert.equal(s.minutes, 3600);
  assert.equal(s.played, 2);
  assert.equal(s.neverPlayed, 1);
  assert.equal(s.scored, 2);
  assert.equal(s.avgScore, 8.3);
  assert.equal(s.favorites, 1);
  assert.equal(s.queued, 1);
  assert.deepEqual(s.byStatus.find(r => r.key === 'playing'), { key: 'playing', count: 1, minutes: 3000 });
  assert.equal(s.scores.find(r => r.key === 9).count, 1); // 9.5 → bucket 9
  assert.equal(s.scores.find(r => r.key === 7).count, 1);
  assert.equal(s.scores.reduce((a, r) => a + r.count, 0), 2);
});

test('genres sorted by count with average score', () => {
  const s = computeStats(statGames(games));
  assert.equal(s.genres[0].key, 'action');
  assert.equal(s.genres[0].count, 2);
  assert.equal(s.genres[0].avgScore, 8.3);
  assert.equal(s.genres.find(g => g.key === 'strategy').avgScore, null);
});

test('marks count Steam data, deck, sources, tops', () => {
  const s = computeStats(statGames(games, true), { top: 2 });
  assert.equal(s.marks.find(m => m.key === 'uaOfficial').count, 2);
  assert.equal(s.deck.verified, 2);
  assert.equal(s.deck.unknown, 2);
  assert.equal(s.family, 1);
  assert.deepEqual(s.sources.map(r => r.count), [3, 1, 0]);
  assert.deepEqual(s.topHours.map(e => e.title), ['Hades', 'Alan Wake 2']);
  assert.deepEqual(s.topScore.map(e => e.title), ['Hades', 'Portal 2']);
});

test('empty list', () => {
  const s = computeStats([]);
  assert.equal(s.total, 0);
  assert.equal(s.avgScore, null);
  assert.equal(s.topHours.length, 0);
});
