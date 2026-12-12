// Pure Steam sync logic: what to add and what to update after the proxy
// answered. No network and no storage: tests/steamsync.test.mjs runs it.
//
// Rules the person set (2026-12-12):
//   0 h, own game                 → planned
//   0 h, from the family library  → considering
//   > 1 h, no activity > 3 months → dropped
// and the gaps filled in:
//   played in the last 3 months   → playing
//   under 1 h, played long ago    → planned
// The automatic status is only kept while statusAuto is true; once the person
// picks a status by hand, sync never touches it again.
import { GENRES } from './schema.js';

export const DAY = 24 * 3600 * 1000;
export const INACTIVE_AFTER = 90 * DAY;
export const DROPPED_MIN_MINUTES = 60;

export function autoStatus({ playtimeMinutes = 0, lastPlayed = 0, family = false }, now) {
  if (!playtimeMinutes) return family ? 'considering' : 'planned';
  const recent = lastPlayed > 0 && now - lastPlayed <= INACTIVE_AFTER;
  if (recent) return 'playing';
  return playtimeMinutes > DROPPED_MIN_MINUTES ? 'dropped' : 'planned';
}

const steamPart = item => (item ? {
  deck: item.deck, uaOfficial: item.uaOfficial, uaAudio: item.uaAudio,
  reviewPercent: item.reviewPercent, reviewCount: item.reviewCount, reviewScore: item.reviewScore,
  tagIds: item.tagIds, developers: item.developers,
} : undefined);

const sameJson = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// entries: current entries (deleted marks included);
// owned: [{ appId, name, playtimeMinutes, lastPlayed }];
// items: { [appId]: parsed store item | null }.
// Returns { add: [entry patches with id], meta: [{ id, patch }] }.
//  - add: Steam games not in the library yet (a deleted mark means the person
//    removed the game on purpose, so it is not brought back);
//  - meta: changes to hours, last played, store data and the automatic status.
export function planSync(entries, owned, items, now) {
  const byId = new Map(entries.map(e => [e.id, e]));
  const add = [], meta = [];
  for (const g of owned) {
    const id = `steam:${g.appId}`;
    const item = items[g.appId] || null;
    const current = byId.get(id);
    if (current?.deleted) continue;
    if (!current) {
      add.push({
        id, source: 'steam', steamAppId: g.appId,
        title: item?.name || g.name || `App ${g.appId}`,
        status: autoStatus(g, now), statusAuto: true,
        genres: (item?.genres || []).filter(x => GENRES.includes(x)),
        playtimeMinutes: g.playtimeMinutes, lastPlayed: g.lastPlayed,
        steam: steamPart(item),
      });
      continue;
    }
    const patch = {};
    if (g.playtimeMinutes !== current.playtimeMinutes) patch.playtimeMinutes = g.playtimeMinutes;
    if (g.lastPlayed !== current.lastPlayed) patch.lastPlayed = g.lastPlayed;
    if (item) {
      const sp = steamPart(item);
      if (!sameJson(sp, current.steam)) patch.steam = sp;
      // Genres come from Steam only while the person has not picked any.
      if (!current.genres.length && item.genres.length) patch.genres = item.genres.filter(x => GENRES.includes(x));
    }
    if (current.statusAuto) {
      const status = autoStatus({ ...current, ...patch }, now);
      if (status !== current.status) patch.status = status;
    }
    if (Object.keys(patch).length) meta.push({ id, patch });
  }
  return { add, meta };
}

// App ids whose store data is missing or older than a week (reviews and
// Deck status change slowly; a weekly refresh is enough).
export const ITEM_REFRESH = 7 * DAY;
export function idsNeedingItems(entries, owned, now) {
  const byId = new Map(entries.map(e => [e.id, e]));
  return owned.map(g => g.appId).filter(appId => {
    const e = byId.get(`steam:${appId}`);
    if (!e) return true;
    if (e.deleted) return false;
    return !e.steam || !e.metaAt || now - e.metaAt > ITEM_REFRESH;
  });
}
