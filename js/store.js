// Device storage. localStorage is the source of truth for this device; sync
// between devices (Google Drive) comes in a later stage and will merge into
// it with mergeEntry(). Without network or sign-in everything works the same.
import { sanitize, mergeEntry } from './logic.js';
import { defaultLang } from './i18n.js';
import { DEFAULT_VIEW } from './filters.js';
import { sanitizeCollections } from './lists.js';
import { sanitizeProfiles, profileKeys, MAIN_ID } from './profiles.js';
import { sanitizePlaylog, addPlay, setRecent } from './playlog.js';
import { sanitizeRuIndex, sanitizeIgnored, setIgnored, mergeIgnored, isRuDev, isIgnored, hiddenFromOffers, ruSources } from './ru.js';
import { sanitizeDealsCache } from './deals.js';

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function persist(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private window: live in memory */ }
}

// Several lists on one device: the active one decides which keys are read.
// Switching lists reloads the page, so everything below sees one list only.
const PROFILES_KEY = 'ogav.profiles.v1';
const storedProfiles = load(PROFILES_KEY, null);
let profiles = sanitizeProfiles(storedProfiles);
// Which account had its PIN entered in this browser session (tab closes = locked again).
const UNLOCKED_KEY = 'ogav.unlocked';
const sessionGet = key => { try { return sessionStorage.getItem(key); } catch { return null; } };
const sessionSet = (key, value) => { try { if (value) sessionStorage.setItem(key, value); else sessionStorage.removeItem(key); } catch { /* ignore */ } };
const { entries: ENTRIES_KEY, settings: SETTINGS_KEY, playlog: PLAYLOG_KEY } = profileKeys(profiles.active);
// Minutes gained per game per day (this device only): week / month on the stats page.
let playlog = sanitizePlaylog(load(PLAYLOG_KEY, null));
const savePlaylog = () => persist(PLAYLOG_KEY, playlog);
// Every time a known game's hours grow — from Steam or from another device — note it.
const notePlay = (prev, next, now) => {
  if (prev && !prev.deleted && next && !next.deleted) playlog = addPlay(playlog, next.id, prev.playtimeMinutes || 0, next.playtimeMinutes || 0, now);
};

let entries = {};
for (const raw of Object.values(load(ENTRIES_KEY, {}))) {
  const clean = sanitize(raw);
  if (clean) entries[clean.id] = clean;
}
const stored = load(SETTINGS_KEY, {});
const FRESH = storedProfiles === null && Object.keys(entries).length === 0 && load(SETTINGS_KEY, null) === null;
const settings = {
  lang: defaultLang(globalThis.navigator?.language),
  ...stored,
  view: { ...DEFAULT_VIEW, ...(stored.view || {}) },
  collections: sanitizeCollections(stored.collections),
  ignored: sanitizeIgnored(stored.ignored),
  // Hide games by Russian developers from recommendations and deals.
  hideRu: stored.hideRu !== false,
};

// The trusted curators' list (ru.js): the same for every list on the device.
const RU_KEY = 'ogav.ru.v1';
let ruIndex = sanitizeRuIndex(load(RU_KEY, null));
const entryOf = appId => (appId ? entries[`steam:${appId}`] : null) || null;
const live = e => (e && !e.deleted ? e : null);
// Recommendation candidates from the Steam store (proxy /discover): a cache of
// this device, shared by its lists; never synced or backed up.
const RECS_KEY = 'ogav.recs.v1';
let recsCache = load(RECS_KEY, null);
// Deals (prices, discount history, Steam wishlist): a cache of what the proxy
// said, shared by all lists on this device. Never synced, never in backups.
const DEALS_KEY = 'ogav.deals.v1';
let deals = sanitizeDealsCache(load(DEALS_KEY, null));

const subscribers = new Set();
const emit = () => subscribers.forEach(fn => fn());
const saveEntries = () => persist(ENTRIES_KEY, entries);

export const store = {
  settings,
  setSetting(key, value) { settings[key] = value; persist(SETTINGS_KEY, settings); },
  setView(patch) { settings.view = { ...settings.view, ...patch }; persist(SETTINGS_KEY, settings); emit(); },

  // Collections live in settings (they hold filters, not games).
  setCollections(list) { settings.collections = sanitizeCollections(list); persist(SETTINGS_KEY, settings); emit(); },

  onChange(fn) { subscribers.add(fn); },

  // "Russian developers" and "Ignore" (ru.js), by Steam App ID — for the
  // library, recommendations and deals alike.
  ruIndex: () => ruIndex,
  setRuIndex(index) { ruIndex = index; persist(RU_KEY, index); emit(); },
  ruSources: appId => ruSources(appId, ruIndex),
  isRuDev: (appId, entry = live(entryOf(appId))) => isRuDev(appId, { entry, ruIndex }),
  isIgnored: appId => isIgnored(appId, settings.ignored),
  hiddenFromOffers: appId => hiddenFromOffers(appId, { entry: live(entryOf(appId)), ruIndex, ignored: settings.ignored, hideRu: settings.hideRu }),
  setIgnored(appId, title, on) { settings.ignored = setIgnored(settings.ignored, appId, title, on, Date.now()); persist(SETTINGS_KEY, settings); emit(); },
  mergeIgnored(incoming) {
    const next = mergeIgnored(settings.ignored, incoming);
    if (JSON.stringify(next) === JSON.stringify(settings.ignored)) return;
    settings.ignored = next; persist(SETTINGS_KEY, settings); emit();
  },

  // Local accounts on this device. The caller reloads the page after switching.
  profiles: () => profiles,
  // A device that never saved anything: the welcome screen offers sign-up.
  freshDevice: () => FRESH,
  unlockedId: () => sessionGet(UNLOCKED_KEY),
  // Settings of any account on this device (the sign-in screen looks up which
  // account a Google email belongs to, and hands it a fresh token).
  profileSettings: id => (id === profiles.active ? settings : load(profileKeys(id).settings, {})) || {},
  patchProfileSettings(id, patch) {
    if (id === profiles.active) { Object.assign(settings, patch); persist(SETTINGS_KEY, settings); return; }
    persist(profileKeys(id).settings, { ...store.profileSettings(id), ...patch });
  },
  setUnlocked(id) { sessionSet(UNLOCKED_KEY, id); },
  seedProfile(id, startSettings) { persist(profileKeys(id).settings, startSettings); },
  setProfiles(next) {
    const clean = sanitizeProfiles(next);
    // A removed list takes its data with it.
    for (const p of profiles.list) {
      if (p.id === MAIN_ID || clean.list.some(q => q.id === p.id)) continue;
      const keys = profileKeys(p.id);
      try { localStorage.removeItem(keys.entries); localStorage.removeItem(keys.settings); localStorage.removeItem(keys.playlog); } catch { /* ignore */ }
    }
    profiles = clean;
    persist(PROFILES_KEY, profiles);
  },

  recsCache: () => (recsCache && typeof recsCache === 'object' && recsCache.items ? recsCache : null),
  setRecsCache(value) { recsCache = value; persist(RECS_KEY, value); },
  dealsCache: () => deals,
  setDealsCache(next) { deals = sanitizeDealsCache(next); persist(DEALS_KEY, deals); },

  playlog: () => playlog,
  // Steam's "last two weeks" numbers from the latest sync of own games.
  setRecent(games, now = Date.now()) { playlog = setRecent(playlog, games, now); savePlaylog(); },

  all: () => Object.values(entries),
  list: () => Object.values(entries).filter(e => !e.deleted),
  get: id => (entries[id] && !entries[id].deleted ? entries[id] : null),

  save(id, patch) {
    const now = Date.now();
    const prev = entries[id] && !entries[id].deleted ? entries[id] : null;
    const next = sanitize({ ...(prev || { added: now }), ...patch, id, updated: now });
    if (!next) return null;
    entries[id] = next; saveEntries(); emit();
    return next;
  },
  // Several small edits at once (e.g. renumbering the priority queue), one redraw.
  saveMany(patches) {
    const now = Date.now();
    let n = 0;
    for (const { id, ...patch } of patches) {
      const prev = store.get(id);
      if (!prev) continue;
      const next = sanitize({ ...prev, ...patch, id, updated: now });
      if (next) { entries[id] = next; n++; }
    }
    if (n) { saveEntries(); emit(); }
  },
  // Data from Steam: does not bump `updated`, so it never wins over the
  // person's own edits when devices merge; `metaAt` dates it instead.
  applySteam({ add = [], meta = [] }) {
    const now = Date.now();
    for (const a of add) {
      // updated: 0, so a game that another device imported and the person
      // then edited is never overwritten by this device's fresh import.
      const clean = sanitize({ ...a, added: now, updated: 0, metaAt: now });
      if (clean) entries[clean.id] = clean;
    }
    for (const { id, patch } of meta) {
      const cur = store.get(id);
      if (!cur) continue;
      const clean = sanitize({ ...cur, ...patch, metaAt: now });
      if (clean) { notePlay(cur, clean, now); entries[id] = clean; }
    }
    if (add.length || meta.length) { saveEntries(); savePlaylog(); emit(); }
  },
  // Deleted entries stay as marks: otherwise an old copy on another device
  // would bring the game back after sync.
  remove(id) {
    const prev = store.get(id);
    entries[id] = { id, deleted: true, updated: Date.now() };
    saveEntries(); emit();
    return prev;
  },
  restore(entry) {
    const next = sanitize({ ...entry, updated: Date.now() });
    if (next) { entries[next.id] = next; saveEntries(); emit(); }
  },
  // Restore from a backup with the same merge rule as sync.
  importMany(list) {
    let n = 0;
    for (const raw of list) {
      const clean = sanitize(raw);
      if (!clean) continue;
      const merged = mergeEntry(entries[clean.id], clean);
      if (merged !== entries[clean.id]) { notePlay(entries[clean.id], merged, Date.now()); entries[clean.id] = merged; n++; }
    }
    if (n) { saveEntries(); savePlaylog(); emit(); }
    return n;
  },
};
