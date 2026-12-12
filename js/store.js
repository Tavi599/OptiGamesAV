// Device storage. localStorage is the source of truth for this device; sync
// between devices (Google Drive) comes in a later stage and will merge into
// it with mergeEntry(). Without network or sign-in everything works the same.
import { sanitize, mergeEntry } from './logic.js';
import { defaultLang } from './i18n.js';
import { DEFAULT_VIEW } from './filters.js';
import { sanitizeCollections } from './lists.js';
import { sanitizeProfiles, profileKeys, MAIN_ID } from './profiles.js';

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function persist(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private window: live in memory */ }
}

// Several lists on one device: the active one decides which keys are read.
// Switching lists reloads the page, so everything below sees one list only.
const PROFILES_KEY = 'ogav.profiles.v1';
let profiles = sanitizeProfiles(load(PROFILES_KEY, null));
const { entries: ENTRIES_KEY, settings: SETTINGS_KEY } = profileKeys(profiles.active);

let entries = {};
for (const raw of Object.values(load(ENTRIES_KEY, {}))) {
  const clean = sanitize(raw);
  if (clean) entries[clean.id] = clean;
}
const stored = load(SETTINGS_KEY, {});
const settings = {
  lang: defaultLang(globalThis.navigator?.language),
  ...stored,
  view: { ...DEFAULT_VIEW, ...(stored.view || {}) },
  collections: sanitizeCollections(stored.collections),
};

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

  // Lists on this device. The caller reloads the page after switching.
  profiles: () => profiles,
  seedProfile(id, startSettings) { persist(profileKeys(id).settings, startSettings); },
  setProfiles(next) {
    const clean = sanitizeProfiles(next);
    // A removed list takes its data with it.
    for (const p of profiles.list) {
      if (p.id === MAIN_ID || clean.list.some(q => q.id === p.id)) continue;
      const keys = profileKeys(p.id);
      try { localStorage.removeItem(keys.entries); localStorage.removeItem(keys.settings); } catch { /* ignore */ }
    }
    profiles = clean;
    persist(PROFILES_KEY, profiles);
  },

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
      if (clean) entries[id] = clean;
    }
    if (add.length || meta.length) { saveEntries(); emit(); }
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
      if (merged !== entries[clean.id]) { entries[clean.id] = merged; n++; }
    }
    if (n) { saveEntries(); emit(); }
    return n;
  },
};
