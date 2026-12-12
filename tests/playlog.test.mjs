import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizePlaylog, addPlay, setRecent, playedIn, dayKey } from '../js/playlog.js';

const DAY = 86400000;
const now = new Date(2026, 11, 12, 15, 0).getTime();

test('growth of a known game counts for the day it was seen', () => {
  let log = sanitizePlaylog(null, now - 40 * DAY);
  log = addPlay(log, 'steam:1', 100, 160, now - 2 * DAY);
  log = addPlay(log, 'steam:1', 160, 200, now);
  log = addPlay(log, 'steam:2', 50, 50, now);     // no change
  log = addPlay(log, 'steam:3', 300, 250, now);   // shrank: nothing
  log = addPlay(log, 'steam:4', undefined, 90, now); // not known before
  assert.deepEqual(log.days[dayKey(now)], { 'steam:1': 40 });
  assert.equal(log.days[dayKey(now - 2 * DAY)]['steam:1'], 60);
});

test('week and month sum the days; old days drop out', () => {
  let log = sanitizePlaylog(null, now - 40 * DAY);
  log = addPlay(log, 'steam:1', 0, 60, now);
  log = addPlay(log, 'steam:2', 0, 30, now - 6 * DAY);
  log = addPlay(log, 'steam:2', 30, 90, now - 7 * DAY); // outside the week
  log = addPlay(log, 'steam:3', 0, 500, now - 35 * DAY); // outside the month
  const w = playedIn(log, 'week', now);
  assert.deepEqual(w.games, [{ id: 'steam:1', minutes: 60 }, { id: 'steam:2', minutes: 30 }]);
  assert.equal(w.minutes, 90);
  assert.equal(w.complete, true);
  const m = playedIn(log, 'month', now);
  assert.deepEqual(m.games.map(g => [g.id, g.minutes]), [['steam:2', 90], ['steam:1', 60]]);
});

test('Steam two-week numbers fill a young log', () => {
  let log = sanitizePlaylog(null, now - DAY);
  log = addPlay(log, 'steam:1', 10, 40, now);
  log = setRecent(log, [{ appId: 1, recentMinutes: 300 }, { appId: 2, recentMinutes: 20 }, { appId: 3 }], now);
  const two = playedIn(log, 'twoWeeks', now);
  assert.deepEqual(two.games, [{ id: 'steam:1', minutes: 300 }, { id: 'steam:2', minutes: 20 }]);
  assert.equal(two.complete, true);
  const month = playedIn(log, 'month', now);
  assert.equal(month.complete, false);
  assert.equal(month.minutes, 320);
  const week = playedIn(log, 'week', now);
  assert.deepEqual(week.games, [{ id: 'steam:1', minutes: 30 }]);
  assert.equal(week.complete, false);
  // Stale Steam numbers are not used.
  assert.equal(playedIn(log, 'twoWeeks', now + 3 * DAY).games.length, 1);
});

test('sanitize drops junk and very old days', () => {
  const log = sanitizePlaylog({ since: 5, days: { 'x': { 'steam:1': 5 }, '2020-01-01': { 'steam:1': 5 }, [dayKey(now)]: { 'steam:1': 5, bad: 3, 'steam:2': -1 } }, recent: { at: 'x', games: { 'steam:9': 7 } } }, now);
  assert.deepEqual(log, { since: 5, days: { [dayKey(now)]: { 'steam:1': 5 } }, recent: { at: 0, games: { 'steam:9': 7 } } });
});
