// Pure Steam sync logic: what to add and what to update after the proxy
// answered. No network and no storage: tests/steamsync.test.mjs runs it.
//
// Rules the person set (2026-12-12):
//   0 h, own game                 → planned
//   0 h, from the family library  → considering  (planFamilySync)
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

// prev: the entry's current Steam data, so the fan-translation check (uaFan,
// uaFanAt, filled by uaScan in steam.js) survives a store data refresh.
const steamPart = (item, prev) => (item ? {
  deck: item.deck, uaOfficial: item.uaOfficial, uaAudio: item.uaAudio,
  reviewPercent: item.reviewPercent, reviewCount: item.reviewCount, reviewScore: item.reviewScore,
  tagIds: item.tagIds, developers: item.developers, cover: item.cover || '', header: item.header || '', released: item.released || 0,
  uaFan: prev?.uaFan, uaFanAt: prev?.uaFanAt, kuli: prev?.kuli,
} : undefined);

// Store data for games that are not in the person's Steam library (Epic games
// found in the Steam store): entries with steamAppId → meta patches.
export function itemPatches(entries, items) {
  const meta = [];
  for (const e of entries) {
    if (!e || e.deleted || !e.steamAppId) continue;
    const item = items?.[e.steamAppId];
    if (!item) continue;
    const patch = { steam: steamPart(item, e.steam) };
    if (!e.genres.length && item.genres?.length) patch.genres = item.genres.filter(x => GENRES.includes(x));
    meta.push({ id: e.id, patch });
  }
  return meta;
}

// KULI catalog's list of fan translations ({ [appId]: { text, url } }, proxy
// /kuli) → meta patches for the Steam games whose entry changes.
export function kuliPatches(entries, apps) {
  const meta = [];
  for (const e of entries) {
    if (!e || e.deleted || !e.steamAppId || !e.steam) continue;
    const a = apps?.[e.steamAppId];
    const next = a && a.text ? { text: String(a.text), url: String(a.url || '') } : undefined;
    if (sameJson(next, e.steam.kuli)) continue;
    meta.push({ id: e.id, patch: { steam: { ...e.steam, kuli: next } } });
  }
  return meta;
}

// Fan-translation check (proxy /uafiles) for Steam games: never checked first,
// then those checked longest ago; one check lasts UA_CHECK_EVERY.
export const UA_CHECK_EVERY = 7 * DAY;
// Checks made before the search got stricter (2026-12-12) are redone.
export const UA_RULES_SINCE = Date.UTC(2026, 11, 12, 13, 30);
export function uaCheckQueue(entries, now, limit) {
  return entries
    .filter(e => e && !e.deleted && e.steamAppId && e.steam
      && !((e.steam.uaFanAt || 0) > UA_RULES_SINCE && now - e.steam.uaFanAt < UA_CHECK_EVERY))
    .sort((a, b) => (a.steam.uaFanAt || 0) - (b.steam.uaFanAt || 0))
    .slice(0, limit);
}
// files: the proxy's answer (best first). Returns a meta patch for store.applySteam.
// Files the person rejected (uaNotFan) are skipped.
export const uaCheckPatch = (entry, files, now) => {
  const no = entry.uaNotFan || [];
  const best = files.find(f => !no.includes(String(f.id)));
  return { id: entry.id, patch: { steam: { ...entry.steam, uaFan: best?.url || '', uaFanAt: now } } };
};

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
    // A game Steam only knows from "recently played" may be a family game:
    // it is added as the person's own, and the family sync moves it.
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
    // Bought a game that was in the family library: it is the person's own now.
    if (current.family && !g.recent) patch.family = false;
    if (g.playtimeMinutes !== current.playtimeMinutes) patch.playtimeMinutes = g.playtimeMinutes;
    if (g.lastPlayed !== current.lastPlayed) patch.lastPlayed = g.lastPlayed;
    if (item) {
      const sp = steamPart(item, current.steam);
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

// Family library (games of other family members, shared with the person).
// They live apart from the person's own games: `family: true`, hidden from
// the main list unless the family filter shows them.
// shared: [{ appId, name, playtimeMinutes, lastPlayed }] from POST /family;
// ownIds: Set of app ids GetOwnedGames listed in the same sync (or null when
// that is unknown): an entry for a game outside it that Steam lists as a
// family game moves to the family library.
export function planFamilySync(entries, shared, items, now, ownIds = null) {
  const byId = new Map(entries.map(e => [e.id, e]));
  const add = [], meta = [];
  for (const g of shared) {
    const id = `steam:${g.appId}`;
    const item = items[g.appId] || null;
    const current = byId.get(id);
    if (current?.deleted) continue;
    if (!current) {
      add.push({
        id, source: 'steam', steamAppId: g.appId, family: true,
        title: item?.name || g.name || `App ${g.appId}`,
        status: autoStatus({ ...g, family: true }, now), statusAuto: true,
        genres: (item?.genres || []).filter(x => GENRES.includes(x)),
        playtimeMinutes: g.playtimeMinutes, lastPlayed: g.lastPlayed,
        steam: steamPart(item),
      });
      continue;
    }
    const patch = {};
    if (!current.family) {
      if (!ownIds || ownIds.has(g.appId)) continue; // the person's own copy: /owned keeps it
      patch.family = true;
    }
    // Family hours can only add to what is known (own sync may know more).
    if (g.playtimeMinutes > current.playtimeMinutes) patch.playtimeMinutes = g.playtimeMinutes;
    if (g.lastPlayed > current.lastPlayed) patch.lastPlayed = g.lastPlayed;
    if (item) {
      const sp = steamPart(item, current.steam);
      if (!sameJson(sp, current.steam)) patch.steam = sp;
      if (!current.genres.length && item.genres.length) patch.genres = item.genres.filter(x => GENRES.includes(x));
    }
    if (current.statusAuto) {
      const status = autoStatus({ ...current, ...patch, family: true }, now);
      if (status !== current.status) patch.status = status;
    }
    if (Object.keys(patch).length) meta.push({ id, patch });
  }
  return { add, meta };
}

// What the person pastes: the value of the steamLoginSecure cookie of
// store.steampowered.com ("7656…%7C%7CeyAi…", URL-encoded or not), the bare
// token, or the old ajaxgetasyncconfig answer ({"data":{"webapi_token":"…"}}),
// which Steam stopped giving to web pages in December 2026.
// Returns the token (a JWT) or ''.
export function tokenFromInput(input) {
  let s = String(input ?? '').trim();
  try { s = decodeURIComponent(s); } catch { /* not URL-encoded */ }
  // Steam's JWT header has spaces ({ "typ": …), so it starts with "eyAi", not
  // the usual "eyJ": look for any three base64url parts.
  const m = s.match(/(?:^|[^\w.-])([\w-]{8,}\.[\w-]{8,}\.[\w-]{8,})(?![\w.-])/);
  return m ? m[1] : '';
}

// JWT payload → { steamId, exp (ms) } or null. Same as worker/steam-core.mjs
// tokenInfo; the page uses it to show whose token it is and when it ends.
export function tokenInfo(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3 || !/^[\w-]+$/.test(parts[1])) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(atob(b64 + '='.repeat((4 - b64.length % 4) % 4)));
    const steamId = String(json.sub || '');
    if (!/^7656119\d{10}$/.test(steamId)) return null;
    return { steamId, exp: Number(json.exp) > 0 ? Number(json.exp) * 1000 : 0 };
  } catch { return null; }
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
    // Data saved before covers were asked for has no `cover` key yet.
    // Data saved before release dates has no `released` key: fetched again once.
    return !e.steam || !e.metaAt || e.steam.cover === undefined || e.steam.released === undefined || now - e.metaAt > ITEM_REFRESH;
  });
}
