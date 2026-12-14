// Pure logic: no DOM, no network, no storage. Covered by tests/logic.test.mjs.
import { getLang } from './i18n.js';
import { RU_MARKS } from './ru.js';
import { SCHEMA_VERSION, STATUSES, SOURCES, MARKS, GENRES, SCORE_MIN, SCORE_MAX, SCORE_STEP, LIMITS } from './schema.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Everything that ends up in href/src goes through here: links come from the
// person, from backups and later from the network. Only http(s) is allowed.
export function safeUrl(u) {
  let s = String(u ?? '').trim();
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s) && /^[^\s/]+\.[^\s/]+/.test(s)) s = 'https://' + s;
  try {
    const x = new URL(s);
    return /^https?:$/.test(x.protocol) ? x.href : '';
  } catch { return ''; }
}

const str = (v, max) => (typeof v === 'string' ? v.trim() : '').slice(0, max);
const time = v => (Number.isFinite(v) && v > 0 ? Math.round(v) : 0);

// Score: 1..10 in steps of 0.5; anything else means "no score" (null).
export function clampScore(v) {
  const n = Number(v);
  if (v === null || v === '' || !Number.isFinite(n) || n <= 0) return null;
  const stepped = Math.round(n / SCORE_STEP) * SCORE_STEP;
  return Math.min(SCORE_MAX, Math.max(SCORE_MIN, stepped));
}
// "+½" button: adds half a point to a whole score, removes it from a half one.
// Never goes above 10 (the total cap).
export function toggleHalf(score) {
  const s = clampScore(score);
  if (s === null) return null;
  if (!Number.isInteger(s)) return s - 0.5;
  return s >= SCORE_MAX ? s : s + 0.5;
}
// Whole score → "9", half → "9.5" / "9,5" (Ukrainian decimal comma).
export function fmtScore(x, lang = getLang()) {
  if (typeof x !== 'number' || x <= 0) return '';
  if (Number.isInteger(x)) return String(x);
  const s = x.toFixed(1);
  return lang === 'uk' ? s.replace('.', ',') : s;
}
export const fmtHours = minutes => {
  const h = (Number(minutes) || 0) / 60;
  if (!h) return '';
  // 3 335 h in Ukrainian, 3,335 h in English (the language's own number rules).
  return h < 10 ? String(Math.round(h * 10) / 10).replace('.', getLang() === 'uk' ? ',' : '.') : Math.round(h).toLocaleString(getLang() === 'uk' ? 'uk-UA' : 'en-GB');
};

// Accepts "620", "https://store.steampowered.com/app/620/Portal_2/",
// "steam://store/620" or a SteamDB link. Returns a number or null.
export function steamAppIdFrom(input) {
  const s = String(input ?? '').trim();
  if (/^\d{1,9}$/.test(s)) return Number(s);
  const m = s.match(/(?:\/app\/|steam:\/\/(?:store|run|rungameid)\/)(\d{1,9})/i);
  return m ? Number(m[1]) : null;
}
// LBK Launcher (Ukrainian fan translations) has no public API and its terms forbid automated
// data collection, and search engines barely index it, so we open its catalog and copy the title
// for the person to paste into the catalog's own search.
export const LBK_CATALOG_URL = 'https://lbklauncher.com/games';
export const steamStoreUrl = appId => (appId ? `https://store.steampowered.com/app/${appId}/` : '');

// Covers. Steam games: the store CDN by App ID — no key and no API needed.
// The tall library art is the main one; the wide header is the fallback for
// games that have no tall art.
const STEAM_ASSETS = 'https://shared.akamai.steamstatic.com/store_item_assets';
const STEAM_CDN = `${STEAM_ASSETS}/steam/apps`;
// Epic covers are full-size originals (often 2–8 MB). Epic's image CDN can
// resize on the fly, as its own store does; the original stays as a fallback.
const EPIC_CDN_RE = /^https:\/\/cdn\d*\.epicgames\.com\/[^?#]+\.(?:jpe?g|png|webp)$/i;
export const epicThumb = url => (EPIC_CDN_RE.test(url || '') ? `${url}?resize=1&w=360&h=480&quality=medium` : '');
export function coverUrls(entry) {
  const list = [];
  const thumb = epicThumb(entry?.coverUrl);
  if (thumb) list.push(thumb);
  if (entry?.coverUrl) list.push(entry.coverUrl);
  if (entry?.steam?.cover) list.push(`${STEAM_ASSETS}/${entry.steam.cover}`);
  if (entry?.steamAppId) {
    list.push(`${STEAM_CDN}/${entry.steamAppId}/library_600x900.jpg`);
    list.push(`${STEAM_CDN}/${entry.steamAppId}/header.jpg`);
  }
  if (entry?.steam?.header) list.push(`${STEAM_ASSETS}/${entry.steam.header}`);
  return list;
}

// Entry id: stable per game, so the same Steam game added twice is one entry.
export function entryId({ source, steamAppId }) {
  if (source === 'steam' && steamAppId) return `steam:${steamAppId}`;
  return `custom:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

// Normalises anything (form, backup, later the network) into a valid entry,
// or returns null. Unknown keys are dropped; deleted entries stay as marks.
export function sanitize(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = str(raw.id, 80);
  if (!/^(steam:\d{1,9}|custom:[a-z0-9]{4,40})$/.test(id)) return null;
  if (raw.deleted) return { id, deleted: true, updated: time(raw.updated) };
  const title = str(raw.title, LIMITS.title);
  if (!title) return null;
  const source = SOURCES.includes(raw.source) ? raw.source : (id.startsWith('steam:') ? 'steam' : 'other');
  const appFromId = id.startsWith('steam:') ? Number(id.slice(6)) : null;
  const steamAppId = appFromId || (Number.isInteger(raw.steamAppId) && raw.steamAppId > 0 ? raw.steamAppId : null);
  const marks = {};
  for (const k of MARKS) marks[k] = raw[k] === true;
  const genres = [...new Set(Array.isArray(raw.genres) ? raw.genres : [])]
    .filter(g => GENRES.includes(g)).slice(0, LIMITS.genres);
  return {
    id, title, source, steamAppId,
    status: STATUSES.includes(raw.status) ? raw.status : 'planned',
    // Independent of the status: a favourite can be playing, planned, dropped…
    favorite: raw.favorite === true,
    // Steam guide / Workshop ids (or 'kuli') the person said are not a fan translation.
    uaNotFan: uaIds(raw.uaNotFan),
    // Steam guide / Workshop ids (or 'kuli') the person marked as a fan translation:
    // a game can have several, from different groups.
    uaFanYes: uaIds(raw.uaFanYes),
    // Place in the "play next" queue: 1 = first; 0 = not in the queue.
    priority: Number.isInteger(raw.priority) && raw.priority > 0 && raw.priority < 100000 ? raw.priority : 0,
    // A game from the Steam family library (someone else's copy): kept apart
    // from the person's own games.
    family: raw.family === true,
    // Epic Games app name when the game is in the person's Epic library (epic.js); '' = not known there.
    epicApp: EPIC_APP_RE.test(raw.epicApp) ? raw.epicApp : '',
    // Epic games: when the Steam store was searched for it (0 = never). Found → steamAppId.
    steamLookupAt: time(raw.steamLookupAt),
    // Epic games: release date from the Epic library file (ms; 0 = unknown). Steam's date wins when there is one.
    epicReleased: Number.isFinite(raw.epicReleased) && raw.epicReleased > 0 && raw.epicReleased < 4e12 ? Math.round(raw.epicReleased) : 0,
    // "Game by Russian developers": '' = as the trusted Steam curators say (ru.js), 'yes' / 'no' = the person's word.
    ruMark: RU_MARKS.includes(raw.ruMark) ? raw.ruMark : '',
    score: clampScore(raw.score),
    genres,
    ...marks,
    uaFanTranslationUrl: safeUrl(str(raw.uaFanTranslationUrl, LIMITS.url)),
    coverUrl: safeUrl(str(raw.coverUrl, LIMITS.url)),
    playtimeMinutes: time(raw.playtimeMinutes),
    lastPlayed: time(raw.lastPlayed),
    note: str(raw.note, LIMITS.note),
    // true while the status was chosen by Steam sync; the person's own choice sets it to false
    statusAuto: raw.statusAuto === true,
    steam: sanitizeSteam(raw.steam),
    metaAt: time(raw.metaAt),
    added: time(raw.added) || time(raw.updated) || 0,
    updated: time(raw.updated),
  };
}

const uaIds = v => [...new Set(Array.isArray(v) ? v : [])].filter(x => typeof x === 'string' && /^(?:\d{1,20}|kuli)$/.test(x)).slice(0, 100);

// Is this found item (Steam guide / Workshop id, or 'kuli') one the person marked?
// Before v10 only one could be marked, by its link in uaFanTranslationUrl.
export function uaFanMarked(entry, id, url) {
  return (entry.uaFanYes || []).includes(id) || Boolean(entry.uaFanTranslation && url && entry.uaFanTranslationUrl === url);
}

// Patch that marks (on) or unmarks one found item, leaving the others as they are.
// The mark itself stays while any item is marked or a link of the person's own is set.
export function uaFanPick(entry, id, url, on) {
  const yes = (entry.uaFanYes || []).filter(x => x !== id);
  if (on) return { uaFanYes: [...yes, id], uaFanTranslation: true, uaFanTranslationUrl: entry.uaFanTranslationUrl || url || '' };
  const link = url && entry.uaFanTranslationUrl === url ? '' : entry.uaFanTranslationUrl || '';
  return { uaFanYes: yes, uaFanTranslationUrl: link, uaFanTranslation: yes.length > 0 || Boolean(link) };
}

const EPIC_APP_RE = /^[\w.:-]{1,100}$/;

// Store data from Steam (filled by sync, never by the person).
const ASSET_RE = /^steam\/apps\/\d+\/[\w\-./]+\.(?:jpg|jpeg|png|webp)(?:\?t=\d+)?$/;
const assetOrUndef = v => (typeof v !== 'string' ? undefined : ASSET_RE.test(v) && !v.includes('..') ? v : '');
const int = (v, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : 0);
export function sanitizeSteam(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    deck: int(raw.deck, 0, 3),
    uaOfficial: raw.uaOfficial === true,
    uaAudio: raw.uaAudio === true,
    reviewPercent: int(raw.reviewPercent, 0, 100),
    reviewCount: int(raw.reviewCount, 0, 1e9),
    reviewScore: int(raw.reviewScore, 0, 9),
    tagIds: (Array.isArray(raw.tagIds) ? raw.tagIds : []).filter(n => Number.isInteger(n) && n > 0).slice(0, 20),
    // Picture paths from Steam (relative to STEAM_ASSETS); absent on old data.
    cover: assetOrUndef(raw.cover),
    header: assetOrUndef(raw.header),
    // Release date (ms, 0 = unknown); absent on data saved before it was asked for.
    released: raw.released === undefined ? undefined : (Number.isFinite(raw.released) && raw.released > 0 && raw.released < 4e12 ? Math.round(raw.released) : 0),
    developers: (Array.isArray(raw.developers) ? raw.developers : []).map(d => str(d, 120)).filter(Boolean).slice(0, 5),
    // Ukrainian fan translation found among Steam guides / Workshop (proxy /uafiles):
    // the best match's link ('' = none found) and when it was checked. Absent = never checked.
    uaFan: typeof raw.uaFan === 'string' ? (UA_FAN_RE.test(raw.uaFan) ? raw.uaFan : '') : undefined,
    uaFanAt: time(raw.uaFanAt) || undefined,
    // Fan translation listed by the KULI catalog (its Steam curator): its note and link.
    kuli: raw.kuli && typeof raw.kuli === 'object' && str(raw.kuli.text, 300)
      ? { text: str(raw.kuli.text, 300), url: safeUrl(str(raw.kuli.url, LIMITS.url)) } : undefined,
  };
}
const UA_FAN_RE = /^https:\/\/steamcommunity\.com\/sharedfiles\/filedetails\/\?id=\d{1,20}$/;

export const uaFileId = url => String(url || '').match(/[?&]id=(\d{1,20})$/)?.[1] || '';

// A mark counts if the person set it or Steam reports it (official Ukrainian;
// a fan translation among the game's Steam guides / Workshop items).
export function hasMark(entry, mark) {
  if (entry[mark]) return true;
  if (mark === 'uaOfficial') return Boolean(entry.steam?.uaOfficial);
  if (mark === 'uaFanTranslation') {
    const no = entry.uaNotFan || [];
    return Boolean((entry.steam?.uaFan && !no.includes(uaFileId(entry.steam.uaFan))) || (entry.steam?.kuli && !no.includes('kuli')));
  }
  return false;
}

// Merge rule for sync and restore: the newer edit wins; on a tie the incoming
// copy wins. Deleted marks take part like any other edit.
// Data from Steam (hours, store data) is dated by `metaAt`, not `updated`, so
// the copy that lost on `updated` still gives its fresher Steam data.
const STEAM_FIELDS = ['steam', 'playtimeMinutes', 'lastPlayed', 'metaAt', 'epicReleased'];
export function mergeEntry(local, incoming) {
  if (!local) return incoming;
  if (!incoming) return local;
  const inWins = (incoming.updated || 0) >= (local.updated || 0);
  const win = inWins ? incoming : local;
  const lose = inWins ? local : incoming;
  if (win.deleted || lose.deleted) return win;
  // Owning the game on Epic is never taken back by an older copy.
  const epicApp = win.epicApp || lose.epicApp || '';
  if ((lose.metaAt || 0) <= (win.metaAt || 0)) return epicApp === (win.epicApp || '') ? win : { ...win, epicApp };
  const out = { ...win, epicApp };
  for (const k of STEAM_FIELDS) out[k] = lose[k];
  // An automatic status follows the fresher Steam data too.
  if (win.statusAuto && lose.statusAuto) out.status = lose.status;
  return out;
}

// Backup file: { app, version, exported, entries: [...], collections: [...] }
export const BACKUP_APP = 'optigames-auto-vault';
export function makeBackup(entries, now = Date.now(), collections = []) {
  return { app: BACKUP_APP, version: SCHEMA_VERSION, exported: now, entries, collections };
}
export function readBackup(data) {
  if (!data || data.app !== BACKUP_APP || !Array.isArray(data.entries)) return null;
  // Older versions only lack fields, and sanitize() fills their defaults.
  if (Number(data.version) > SCHEMA_VERSION) return null;
  return data.entries.map(sanitize).filter(Boolean);
}
