// Taste for the library's picks, the "taste match" sort and the Deals page
// (Tavi, 2026-12-13). Pure: no DOM, no network, no storage. Covered by tests/taste.test.mjs.
//
// Separate criteria, each with its own data and its own 0..1 score for a game,
// so they really tell games apart:
//   like    — closest single liked game (tag cosine): "89% · like Hades";
//   genres  — the game's genres among the genres the person plays and rates most;
//   recent  — closest game played in the last 4 weeks (the current mood);
//   reviews — Steam reviews (share of positive, trusted more with more reviews);
//   dislike — closest game scored low or dropped: lowers the match (a minus);
//   wish    — closest game on the Steam wishlist (Deals page only).
// match = mean of the positive criteria that are on and have data, lowered by
// "dislike". The person switches criteria off in the "Taste" menu (view.tasteOff).
import { tagVector, cosine, reviewQuality } from './recs.js';
import { entryGenres } from './genres.js';

export const CRITERIA = ['like', 'genres', 'recent', 'reviews', 'dislike'];
export const DEAL_CRITERIA = [...CRITERIA, 'wish'];
export const RECENT_DAYS = 28;
const DAY = 24 * 3600 * 1000;
// Below this, a game is not "like" another one.
export const MIN_LIKE = 0.3;
// The most "not mine" can take off the match.
const DISLIKE_MAX = 0.5;

// Switched-off criteria among `keys`; all off = all on.
export function sanitizeTasteOff(off, keys = CRITERIA) {
  const list = keys.filter(k => Array.isArray(off) && off.includes(k));
  return list.length < keys.length ? list : [];
}

const hours = e => (e.playtimeMinutes || 0) / 60;
// Liked: scored 8+, a favourite, or 20+ hours and not dropped or scored low.
export const isLiked = e => (e.score || 0) >= 8 || Boolean(e.favorite)
  || (hours(e) >= 20 && e.status !== 'dropped' && !(e.score && e.score < 6));
// Not mine: scored 5 or less, or dropped (unless scored well or a favourite).
export const isDisliked = e => (e.score > 0 && e.score <= 5)
  || (e.status === 'dropped' && !((e.score || 0) >= 7) && !e.favorite);
export const playedLately = (e, now) => e.lastPlayed > 0 && now - e.lastPlayed <= RECENT_DAYS * DAY;

// Genre → 0..1: how much the person plays and rates games of that genre.
export function genreWeights(source) {
  const raw = new Map();
  for (const e of source) {
    if (isDisliked(e)) continue;
    const w = (e.score ? Math.max(0, (e.score - 5) / 5) : 0) + (e.favorite ? 1 : 0) + Math.min(1, hours(e) / 50);
    if (!w) continue;
    for (const g of entryGenres(e)) raw.set(g, (raw.get(g) || 0) + w);
  }
  const max = Math.max(0, ...raw.values());
  const out = new Map();
  if (max) for (const [g, v] of raw) out.set(g, v / max);
  return out;
}

const pool = list => list.filter(e => e.steam?.tagIds?.length).map(e => ({ e, v: tagVector(e.steam.tagIds) }));
// The closest games of a pool (the game itself left out) → [{ e, s }], best first.
function closest(v, list, selfId, n = 2) {
  const out = [];
  for (const p of list) {
    if (p.e.id === selfId) continue;
    const s = cosine(v, p.v);
    if (s > 0) out.push({ e: p.e, s });
  }
  return out.sort((a, b) => b.s - a.s || a.e.title.localeCompare(b.e.title)).slice(0, n);
}

// source: the person's own games the taste comes from. opts:
//   liked(e) — which games are "liked" (the pick's own idea: favourites, scores);
//   off — switched-off criteria; keys — the criteria there are (DEAL_CRITERIA on Deals);
//   wish — wishlist games as entries ({ id, title, steam: { tagIds } });
//   now.
// → { match(e) → 0..1, explain(e) → { match, parts: [{ key, value, like?: [titles], games?: [entries], genres? }] },
//     likedCount }. A part's value is 0..1 (dislike: 0..−0.5); parts come strongest first.
export function buildTaste(source, { liked = isLiked, off = [], keys = CRITERIA, wish = [], now = Date.now() } = {}) {
  const skip = sanitizeTasteOff(off, keys);
  const on = k => keys.includes(k) && !skip.includes(k);
  const L = on('like') ? pool(source.filter(liked)) : [];
  const R = on('recent') ? pool(source.filter(e => playedLately(e, now))) : [];
  const D = on('dislike') ? pool(source.filter(isDisliked)) : [];
  const W = on('wish') ? pool(wish) : [];
  const gw = on('genres') ? genreWeights(source) : new Map();
  const memo = new Map();
  const explain = e => {
    const id = e.id || '';
    if (id && memo.has(id)) return memo.get(id);
    const v = tagVector(e.steam?.tagIds);
    const parts = [];
    const near = (key, list) => {
      if (!list.length || !v.size) return;
      const c = closest(v, list, id);
      const near = c.filter(x => x.s >= MIN_LIKE).map(x => x.e);
      parts.push({ key, value: c[0]?.s || 0, like: near.map(x => x.title), games: near });
    };
    near('like', L);
    if (gw.size) {
      const gs = [...entryGenres(e)].map(g => ({ g, w: gw.get(g) || 0 })).sort((a, b) => b.w - a.w).slice(0, 3);
      if (gs.length) parts.push({ key: 'genres', value: gs.reduce((s, x) => s + x.w, 0) / gs.length, genres: gs.filter(x => x.w > 0).slice(0, 2).map(x => x.g) });
    }
    near('recent', R);
    if (on('reviews') && e.steam?.reviewCount) parts.push({ key: 'reviews', value: reviewQuality(e.steam) });
    near('wish', W);
    let match = parts.length ? parts.reduce((s, p) => s + p.value, 0) / parts.length : 0;
    if (D.length && v.size) {
      const c = closest(v, D, id, 1)[0];
      if (c && c.s >= MIN_LIKE) {
        const minus = DISLIKE_MAX * c.s;
        match *= 1 - minus;
        parts.push({ key: 'dislike', value: -minus, like: [c.e.title] });
      }
    }
    const out = { match, parts: parts.sort((a, b) => b.value - a.value) };
    if (id) memo.set(id, out);
    return out;
  };
  return { match: e => explain(e).match, explain, likedCount: L.length };
}
