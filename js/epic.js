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
  return { appName, title, cover };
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
      if (Object.keys(patch).length) meta.push({ id, patch });
      continue;
    }
    if (free(twin)) {
      dupes++;
      marking.add(twin.id);
      meta.push({ id: twin.id, patch: { epicApp: g.appName } });
      continue;
    }
    // The title is on a card already (two Epic records with one title): one card.
    if (key && taken.has(key)) { dupes++; continue; }
    if (key) taken.add(key);
    add.push({ id, source: 'epic', epicApp: g.appName, title: g.title, coverUrl: g.cover, status: 'planned', statusAuto: false });
  }
  return { add, meta, remove, dupes, known };
}

// Epic store search for a game (the export has no reliable store page link).
export const epicStoreUrl = title => (title ? `https://store.epicgames.com/browse?q=${encodeURIComponent(title)}&sortBy=relevancy&sortDir=DESC&count=40` : '');
