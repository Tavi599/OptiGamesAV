// Epic Games library from a file. Epic has no public API for a player's
// library, so the person exports it with a launcher that signs in to Epic:
//  - Heroic Games Launcher keeps it in store_cache/legendary_library.json
//    ({ library: [{ app_name, title, art_square, art_cover, install: { is_dlc } }] });
//  - Legendary: `legendary list --json` (an array of games with `metadata`),
//    or the files of its metadata folder (one game each).
// Pure: no DOM, no storage.
import { safeUrl } from './logic.js';

// Entry id for an Epic game: stable per game, so a second import finds the
// same entry. It stays inside the `custom:` id format every version accepts.
export function epicEntryId(appName) {
  const key = String(appName || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 36);
  return key ? `custom:epic${key}` : '';
}

const pickImage = (images, types) => {
  for (const type of types) {
    const hit = images.find(i => i && i.type === type && typeof i.url === 'string');
    if (hit) return hit.url;
  }
  return '';
};
const cleanUrl = url => (url && url !== 'fallback' ? safeUrl(url) : '');

// Release date in Epic's catalog data: the earliest `releaseInfo[].dateAdded`,
// else the catalog item's `creationDate`. ms, 0 = unknown.
const MIN_DATE = Date.UTC(1975, 0, 1);
function epicDate(meta) {
  const ok = s => { const ms = typeof s === 'string' ? Date.parse(s) : NaN; return ms > MIN_DATE && ms < 4e12 ? ms : 0; };
  const rel = (Array.isArray(meta?.releaseInfo) ? meta.releaseInfo : []).map(r => ok(r?.dateAdded)).filter(Boolean);
  return rel.length ? Math.min(...rel) : ok(meta?.creationDate);
}

// One game record (Heroic or Legendary) → { appName, title, cover } or null
// (DLC, add-ons, apps that are not games, broken records).
function readGame(g) {
  if (!g || typeof g !== 'object') return null;
  const appName = typeof g.app_name === 'string' ? g.app_name : '';
  if (!appName) return null;
  // Heroic: one launcher keeps Epic, GOG and Amazon games; only Epic here.
  if (g.runner && g.runner !== 'legendary') return null;
  if (g.install?.is_dlc) return null;
  const meta = g.metadata && typeof g.metadata === 'object' ? g.metadata : null;
  if (meta?.mainGameItem) return null;
  const cats = Array.isArray(meta?.categories) ? meta.categories.map(c => c?.path) : [];
  if (cats.length && !cats.includes('games')) return null;
  const title = String(g.title || g.app_title || meta?.title || '').trim();
  if (!title) return null;
  const images = Array.isArray(meta?.keyImages) ? meta.keyImages : [];
  // Tall box art first: the library shows tall covers.
  const cover = cleanUrl(g.art_square)
    || cleanUrl(pickImage(images, ['DieselGameBoxTall', 'OfferImageTall', 'DieselStoreFrontTall']))
    || cleanUrl(g.art_cover)
    || cleanUrl(pickImage(images, ['DieselGameBox', 'OfferImageWide']));
  return { appName, title, cover, released: epicDate(meta) };
}

// Parsed JSON of one file → list of game records, or null if the file is not
// an Epic library export.
function recordsOf(data) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return null;
  if (Array.isArray(data.library)) return data.library;
  if (Array.isArray(data.games)) return data.games;
  if (typeof data.app_name === 'string') return [data];
  return null;
}

// Several files (JSON texts) → { games: [{ appName, title, cover }], bad: n }.
// `bad` counts files that are not an Epic library export.
export function parseEpicFiles(texts) {
  const byApp = new Map();
  let bad = 0;
  for (const text of texts) {
    let records = null;
    try { records = recordsOf(JSON.parse(text)); } catch { records = null; }
    const games = (records || []).map(readGame).filter(Boolean);
    if (!games.length) { bad++; continue; }
    for (const g of games) if (!byApp.has(g.appName)) byApp.set(g.appName, g);
  }
  return { games: [...byApp.values()], bad };
}

// Title key for spotting the same game bought in two stores: case, marks,
// punctuation and common edition names do not matter.
const EDITION_RE = /\s*[-:–(]?\s*\b(?:(?:digital\s+)?deluxe|ultimate|complete|definitive|standard|gold|special|enhanced|game\s+of\s+the\s+year|goty)(?:\s+edition)?\)?\s*$/;
export function titleKey(title) {
  let s = String(title || '').replace(/[™®©]/g, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[™®©]/g, '').replace(/&/g, ' and ').replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 2; i++) s = s.replace(EDITION_RE, '').replace(/\s+edition$/, '').trim();
  return s.replace(/[^\p{L}\p{N}]+/gu, '');
}

// entries: current entries (deleted marks included); games from parseEpicFiles.
// Returns { add: [entries], meta: [{ id, patch }], remove: [ids], dupes, known }:
//  - add: games not in the library yet, as Epic games. A game the person
//    deleted is not brought back;
//  - meta: a game already in the list under the same title (bought on Steam
//    too, or added by hand) gets `epicApp`, so one card shows both stores
//    (dupes); an earlier Epic import with no cover gets one;
//  - remove: an earlier Epic import nobody touched (updated 0) whose twin has
//    since come from Steam: folded into that twin.
// Nothing the person set (title, score, status, marks, notes) is touched.
export function planEpicImport(entries, games) {
  const live = entries.filter(e => !e.deleted);
  const byId = new Map(entries.map(e => [e.id, e]));
  const byApp = new Map(live.filter(e => e.epicApp).map(e => [e.epicApp, e]));
  // Title → live entry that is not an Epic import (Steam, family, by hand).
  const twins = new Map();
  for (const e of live) if (e.source !== 'epic') { const k = titleKey(e.title); if (k && !twins.has(k)) twins.set(k, e); }
  const taken = new Set(live.map(e => titleKey(e.title)));
  const add = [], meta = [], remove = [];
  const marking = new Set(); // twins marked by this import
  const free = twin => twin && !twin.epicApp && !marking.has(twin.id);
  let dupes = 0, known = 0;
  for (const g of games) {
    const id = epicEntryId(g.appName);
    if (!id) continue;
    const key = titleKey(g.title);
    const twin = key ? twins.get(key) : null;
    const cur = byId.get(id);
    const marked = byApp.get(g.appName);
    if (marked && marked.id !== id) { known++; continue; }
    if (cur) {
      known++;
      if (cur.deleted) continue;
      if (free(twin) && !(cur.updated > 0)) {
        marking.add(twin.id);
        meta.push({ id: twin.id, patch: { epicApp: g.appName } });
        remove.push(id);
        continue;
      }
      const patch = {};
      if (!cur.epicApp) patch.epicApp = g.appName;
      if (!cur.coverUrl && g.cover) patch.coverUrl = g.cover;
      if (g.released && cur.epicReleased !== g.released) patch.epicReleased = g.released;
      if (Object.keys(patch).length) meta.push({ id, patch });
      continue;
    }
    if (free(twin)) {
      dupes++;
      marking.add(twin.id);
      meta.push({ id: twin.id, patch: { epicApp: g.appName, ...(g.released ? { epicReleased: g.released } : {}) } });
      continue;
    }
    // The title is on a card already (two Epic records with one title): one card.
    if (key && taken.has(key)) { dupes++; continue; }
    if (key) taken.add(key);
    add.push({ id, source: 'epic', epicApp: g.appName, title: g.title, coverUrl: g.cover, epicReleased: g.released || 0, status: 'planned', statusAuto: false });
  }
  return { add, meta, remove, dupes, known };
}

// ---- Steam data for Epic games ---------------------------------------------
// An Epic game is looked up in the Steam store by title (proxy /search); the
// Steam App ID found gives it Steam reviews, tags, Deck and Ukrainian data.
// Not found = an Epic exclusive (looked up again after LOOKUP_AGAIN).
const DAY = 24 * 3600 * 1000;
export const LOOKUP_AGAIN = 30 * DAY;
export const ITEMS_AGAIN = 7 * DAY;
const isEpicOnly = e => e && !e.deleted && e.source === 'epic';

export function steamLookupQueue(entries, now, limit = Infinity) {
  return entries.filter(e => isEpicOnly(e) && !e.steamAppId && (!e.steamLookupAt || now - e.steamLookupAt > LOOKUP_AGAIN))
    .sort((a, b) => (a.steamLookupAt || 0) - (b.steamLookupAt || 0)).slice(0, limit);
}

// Steam search answer [{ appId, name }] → the app with the same title, or 0.
export function pickSteamMatch(title, apps) {
  const key = titleKey(title);
  if (!key) return 0;
  return (apps || []).find(a => titleKey(a.name) === key)?.appId || 0;
}

// Epic game with no Steam match (looked up, nothing found): an Epic exclusive.
export const isEpicExclusive = e => isEpicOnly(e) && !e.steamAppId && e.steamLookupAt > 0;

// queue: entries asked about; results: { [title]: apps | null } from /search.
// Returns { meta, remove } like planEpicImport. A game whose Steam twin is in
// the list already (title differed at import) is folded into it when nobody
// edited the Epic card.
export function planSteamLookup(entries, queue, results, now) {
  const live = new Map(entries.filter(e => !e.deleted).map(e => [e.id, e]));
  const meta = [], remove = [];
  const marking = new Set();
  for (const e of queue) {
    const apps = results?.[e.title];
    if (apps === null || apps === undefined) continue;   // Steam did not answer: ask later
    const appId = pickSteamMatch(e.title, apps);
    const twin = appId ? live.get(`steam:${appId}`) : null;
    if (twin && !twin.epicApp && !marking.has(twin.id) && !(e.updated > 0)) {
      marking.add(twin.id);
      meta.push({ id: twin.id, patch: { epicApp: e.epicApp || e.id.replace(/^custom:epic/, '') } });
      remove.push(e.id);
      continue;
    }
    meta.push({ id: e.id, patch: appId ? { steamAppId: appId, steamLookupAt: now } : { steamLookupAt: now } });
  }
  return { meta, remove };
}

// App ids of Epic games found on Steam whose store data is missing or a week old.
export function epicItemIds(entries, now) {
  return [...new Set(entries.filter(e => isEpicOnly(e) && e.steamAppId && (!e.steam || !e.metaAt || e.steam.released === undefined || now - e.metaAt > ITEMS_AGAIN)).map(e => e.steamAppId))];
}

// App ids of the other games with a Steam page whose store data is missing or a
// week old: family games (their list needs a day-long token, their store data
// does not) and games added by hand with a Steam link. Own Steam games are
// refreshed by the Steam sync, Epic games by epicItemIds.
export function extraItemIds(entries, now) {
  return [...new Set(entries.filter(e => e && !e.deleted && e.steamAppId && (e.family || (e.source !== 'steam' && !isEpicOnly(e)))
    && (!e.steam || !e.metaAt || e.steam.released === undefined || now - e.metaAt > ITEMS_AGAIN)).map(e => e.steamAppId))];
}

// Epic store search for a game (the export has no reliable store page link).
export const epicStoreUrl = title => (title ? `https://store.epicgames.com/browse?q=${encodeURIComponent(title)}&sortBy=relevancy&sortDir=DESC&count=40` : '');
