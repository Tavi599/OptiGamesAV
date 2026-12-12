// Statistics of the list: pure numbers, no DOM. Covered by tests/stats.test.mjs.
import { STATUSES, SOURCES, MARKS, DECK } from './schema.js';
import { hasMark } from './logic.js';

const avg = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round1 = x => (x === null ? null : Math.round(x * 10) / 10);

// Which games count: own only, or own + Steam family library.
export const statGames = (entries, withFamily = false) =>
  entries.filter(e => e && !e.deleted && (withFamily || !e.family));

export function computeStats(games, { top = 10 } = {}) {
  const minutes = games.reduce((s, e) => s + (e.playtimeMinutes || 0), 0);
  const scored = games.filter(e => e.score);

  const byStatus = STATUSES.map(key => {
    const list = games.filter(e => e.status === key);
    return { key, count: list.length, minutes: list.reduce((s, e) => s + (e.playtimeMinutes || 0), 0) };
  });

  // Score buckets 1..10: 8 and 8.5 both go to "8".
  const scores = Array.from({ length: 10 }, (_, i) => ({ key: i + 1, count: 0 }));
  for (const e of scored) scores[Math.min(10, Math.floor(e.score)) - 1].count++;

  const genreMap = new Map();
  for (const e of games) {
    for (const g of e.genres || []) {
      const r = genreMap.get(g) || { key: g, count: 0, minutes: 0, scores: [] };
      r.count++;
      r.minutes += e.playtimeMinutes || 0;
      if (e.score) r.scores.push(e.score);
      genreMap.set(g, r);
    }
  }
  const genres = [...genreMap.values()]
    .map(({ scores: s, ...r }) => ({ ...r, avgScore: round1(avg(s)) }))
    .sort((a, b) => b.count - a.count || b.minutes - a.minutes || a.key.localeCompare(b.key));

  const deck = Object.fromEntries(Object.entries(DECK).map(([name, v]) => [name, games.filter(e => (e.steam?.deck || 0) === v).length]));

  return {
    total: games.length,
    minutes,
    played: games.filter(e => e.playtimeMinutes > 0).length,
    neverPlayed: games.filter(e => !e.playtimeMinutes).length,
    scored: scored.length,
    avgScore: round1(avg(scored.map(e => e.score))),
    favorites: games.filter(e => e.favorite).length,
    queued: games.filter(e => e.priority > 0).length,
    family: games.filter(e => e.family).length,
    byStatus,
    scores,
    genres,
    sources: SOURCES.map(key => ({ key, count: games.filter(e => e.source === key).length })),
    marks: MARKS.map(key => ({ key, count: games.filter(e => hasMark(e, key)).length })),
    deck,
    topHours: games.filter(e => e.playtimeMinutes > 0)
      .sort((a, b) => b.playtimeMinutes - a.playtimeMinutes || a.title.localeCompare(b.title))
      .slice(0, top),
    topScore: scored.slice()
      .sort((a, b) => b.score - a.score || (b.playtimeMinutes || 0) - (a.playtimeMinutes || 0) || a.title.localeCompare(b.title))
      .slice(0, top),
  };
}
