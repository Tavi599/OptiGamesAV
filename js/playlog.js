// Play log: how many minutes each game gained, day by day. Steam keeps only
// the total and "last two weeks", so a week or a month is counted from the
// totals this device sees growing. Pure: the log is a plain object that
// store.js loads and saves. Covered by tests/playlog.test.mjs.
//
// Shape: { since: ms, days: { 'YYYY-MM-DD': { [entryId]: minutes } },
//          recent: { at: ms, games: { [entryId]: minutes in the last 2 weeks } } }

export const KEEP_DAYS = 400;
const DAY = 86400000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^(steam:\d{1,9}|custom:[a-z0-9]{4,40})$/;
const mins = v => (Number.isFinite(v) && v > 0 ? Math.min(Math.round(v), 1e7) : 0);

// Local calendar day of a moment.
export function dayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const cleanMap = raw => {
  const out = {};
  if (raw && typeof raw === 'object') for (const [id, m] of Object.entries(raw)) if (ID_RE.test(id) && mins(m)) out[id] = mins(m);
  return out;
};

export function sanitizePlaylog(raw, now = Date.now()) {
  const since = Number.isFinite(raw?.since) && raw.since > 0 ? raw.since : now;
  const days = {};
  const oldest = dayKey(now - KEEP_DAYS * DAY);
  for (const [k, v] of Object.entries(raw?.days || {})) {
    if (!DAY_RE.test(k) || k < oldest) continue;
    const m = cleanMap(v);
    if (Object.keys(m).length) days[k] = m;
  }
  const recent = { at: Number.isFinite(raw?.recent?.at) ? raw.recent.at : 0, games: cleanMap(raw?.recent?.games) };
  return { since, days, recent };
}

// A known game's total grew from `before` to `after`: the difference counts
// for the day it was seen. New games and shrinking totals count nothing.
export function addPlay(log, id, before, after, now) {
  const delta = mins(after) - mins(before);
  if (!Number.isFinite(before) || delta <= 0 || !ID_RE.test(id)) return log;
  const k = dayKey(now);
  const day = { ...(log.days[k] || {}) };
  day[id] = (day[id] || 0) + delta;
  return { ...log, days: { ...log.days, [k]: day } };
}

// Steam's own "last two weeks" numbers from the latest sync.
export function setRecent(log, games, now) {
  const map = {};
  for (const g of games || []) if (Number.isInteger(g.appId) && mins(g.recentMinutes)) map[`steam:${g.appId}`] = mins(g.recentMinutes);
  return { ...log, recent: { at: now, games: map } };
}

export const PERIODS = { week: 7, twoWeeks: 14, month: 30 };

// Minutes per game in the last `days` days (today included).
function fromLog(log, days, now) {
  const first = dayKey(now - (days - 1) * DAY);
  const out = {};
  for (const [k, m] of Object.entries(log.days)) {
    if (k < first) continue;
    for (const [id, n] of Object.entries(m)) out[id] = (out[id] || 0) + n;
  }
  return out;
}

// Games played in a period: [{ id, minutes }], most played first.
// `complete` is false while the log is younger than the period. Steam's
// two-week numbers fill in what the log cannot know yet (they are exact for
// two weeks and a lower bound for a month), when they are fresh.
export function playedIn(log, period, now = Date.now()) {
  const days = PERIODS[period] || 7;
  const map = fromLog(log, days, now);
  const freshRecent = log.recent.at && now - log.recent.at < 2 * DAY;
  if (freshRecent && days >= 14) {
    for (const [id, n] of Object.entries(log.recent.games)) map[id] = Math.max(map[id] || 0, n);
  }
  const games = Object.entries(map).map(([id, minutes]) => ({ id, minutes }))
    .sort((a, b) => b.minutes - a.minutes || a.id.localeCompare(b.id));
  const logDays = Math.floor((now - log.since) / DAY) + 1;
  const complete = logDays >= days || (days === 14 && Boolean(freshRecent));
  return { games, minutes: games.reduce((s, g) => s + g.minutes, 0), complete, since: log.since };
}
