// Steam sync runner: talks to the proxy, hands the answers to the pure plan
// in steamsync.js and applies it to the store. Runs on start, every
// SYNC_EVERY while the app is open, and when the tab comes back after a while.
import { PROXY_URL, SYNC_EVERY } from './config.js';
import { planSync, planFamilySync, idsNeedingItems, tokenInfo, uaCheckQueue, uaCheckPatch, kuliPatches, itemPatches } from './steamsync.js';
import { steamLookupQueue, planSteamLookup, epicItemIds, extraItemIds } from './epic.js';
import { store } from './store.js';
import { RU_CURATORS, buildRuIndex } from './ru.js';

const BATCH = 100;
let running = null;
const listeners = new Set();
// state: { busy, error, lastSync, result: { added, updated } }
export const syncState = { busy: false, error: '', lastSync: store.settings.steamLastSync || 0, result: null };
export const onSyncState = fn => listeners.add(fn);
const notify = () => listeners.forEach(fn => fn(syncState));

export const proxyReady = () => Boolean(proxyUrl());
// A dev override (localStorage 'ogav.proxy') helps test a new proxy without a commit.
const proxyUrl = () => (globalThis.localStorage?.getItem('ogav.proxy') || PROXY_URL).replace(/\/+$/, '');

// A request that hangs is given up after REQUEST_TIMEOUT, so nothing waits forever.
const REQUEST_TIMEOUT = 30000;
export async function getJson(path, init = {}) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT) : 0;
  let res;
  try {
    res = await fetch(proxyUrl() + path, { ...init, headers: { accept: 'application/json' }, ...(ctrl ? { signal: ctrl.signal } : {}) });
  } catch (e) {
    throw Object.assign(new Error('network'), { code: e?.name === 'AbortError' ? 'timeout' : 'network' });
  } finally {
    clearTimeout(timer);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || 'other'), { code: body.error || 'other', retryAfter: Number(body.retryAfter) || 0 });
  return body;
}

async function storeItems(games, now) {
  const need = idsNeedingItems(store.all(), games, now);
  const items = {};
  for (let i = 0; i < need.length; i += BATCH) {
    const part = await getJson(`/items?ids=${need.slice(i, i + BATCH).join(',')}`);
    Object.assign(items, part.items || {});
  }
  return items;
}

// Family library: only while the person's Steam web token is valid (about a
// day). The token stays on this device; the proxy passes it to Steam and
// forgets it. An expired token is dropped so it is not sent again.
// family: { busy, error, lastSync, count, name }
export const familyState = { error: '', lastSync: store.settings.familyLastSync || 0, count: store.settings.familyCount || 0, name: store.settings.familyName || '' };
export const familyToken = () => {
  const token = store.settings.familyToken || '';
  const info = tokenInfo(token);
  return info && (!info.exp || info.exp > Date.now() + 60000) ? { token, ...info } : null;
};

async function syncFamily(ownIds) {
  const tok = familyToken();
  if (!tok) {
    if (store.settings.familyToken) { store.setSetting('familyToken', ''); familyState.error = 'token_expired'; }
    return { added: 0, updated: 0 };
  }
  try {
    const { games, familyName } = await getJson('/family', {
      method: 'POST',
      // text/plain keeps it a "simple" request: no CORS preflight.
      body: JSON.stringify({ token: tok.token }),
    });
    const now = Date.now();
    const items = await storeItems(games, now);
    const plan = planFamilySync(store.all(), games, items, now, ownIds);
    store.applySteam(plan);
    Object.assign(familyState, { error: '', lastSync: now, count: games.length, name: familyName || '' });
    store.setSetting('familyLastSync', now);
    store.setSetting('familyCount', games.length);
    store.setSetting('familyName', familyState.name);
    return { added: plan.add.length, updated: plan.meta.length };
  } catch (e) {
    familyState.error = e.code || 'other';
    if (e.code === 'token_expired' || e.code === 'bad_token') store.setSetting('familyToken', '');
    return { added: 0, updated: 0 };
  }
}

export function syncNow() {
  const profile = store.settings.steamProfile;
  const withFamily = Boolean(store.settings.familyToken);
  if ((!profile && !withFamily) || !proxyReady()) return Promise.resolve(null);
  if (running) return running;
  syncState.busy = true; syncState.error = ''; notify();
  running = (async () => {
    let added = 0, updated = 0, ownIds = null;
    try {
      if (profile) {
        const { steamId, games } = await getJson(`/owned?profile=${encodeURIComponent(profile)}`);
        if (steamId && steamId !== store.settings.steamId) store.setSetting('steamId', steamId);
        const now = Date.now();
        const items = await storeItems(games, now);
        const plan = planSync(store.all(), games, items, now);
        store.setRecent(games, now);
        store.applySteam(plan);
        added += plan.add.length; updated += plan.meta.length;
        ownIds = new Set(games.filter(g => !g.recent).map(g => g.appId));
        // The Deals page skips games the person already owns.
        store.setSetting('steamOwned', [...ownIds]);
        syncState.lastSync = now;
        store.setSetting('steamLastSync', now);
      }
    } catch (e) {
      syncState.error = e.code || 'other';
    }
    if (withFamily) {
      const r = await syncFamily(ownIds);
      added += r.added; updated += r.updated;
    }
    syncState.result = { added, updated };
    syncState.busy = false; running = null; notify();
    uaScan();
    return syncState.result;
  })();
  return running;
}

// Trusted curators' warnings about Russian developers (ru.js): once a day, for
// every list, with or without a Steam profile (recommendations need it too).
const RU_EVERY = 24 * 3600 * 1000;
let ruBusy = false;
export async function ruSync(force = false) {
  if (ruBusy || !proxyReady()) return;
  if (!force && Date.now() - (store.ruIndex()?.at || 0) < RU_EVERY) return;
  ruBusy = true;
  try {
    const answers = await Promise.all(RU_CURATORS.map(c => getJson(`/ru?curator=${c.id}`).then(r => r.apps, () => null)));
    const index = buildRuIndex(answers, Date.now());
    if (index) store.setRuIndex(index);
  } finally {
    ruBusy = false;
  }
}

let timer = 0;
// Epic games: find each in the Steam store by title (proxy /search), then
// fetch its Steam store data (reviews, tags, Deck, Ukrainian). Batches go one
// after another with a pause, so Steam's store search is not hammered; what
// Steam did not answer is asked again on the next run.
const SEARCH_BATCH = 20;
const SEARCH_PAUSE = 1500;
export const epicSteamState = { busy: false, done: 0, total: 0 };
let epicBusy = false;
export async function epicSteamSync() {
  if (epicBusy || !proxyReady()) return;
  epicBusy = true;
  try {
    const queue = steamLookupQueue(store.all(), Date.now());
    Object.assign(epicSteamState, { busy: queue.length > 0, done: 0, total: queue.length });
    if (queue.length) notify();
    for (let i = 0; i < queue.length; i += SEARCH_BATCH) {
      const part = queue.slice(i, i + SEARCH_BATCH);
      const qs = part.map(e => 't=' + encodeURIComponent(e.title)).join('&');
      const { results } = await getJson(`/search?${qs}`);
      const plan = planSteamLookup(store.all(), part, results || {}, Date.now());
      store.applySteam(plan);
      for (const id of plan.remove) store.remove(id);
      epicSteamState.done = Math.min(queue.length, i + part.length);
      notify();
      if (i + SEARCH_BATCH < queue.length) await new Promise(r => setTimeout(r, SEARCH_PAUSE));
    }
    const ids = [...new Set([...epicItemIds(store.all(), Date.now()), ...extraItemIds(store.all(), Date.now())])];
    for (let i = 0; i < ids.length; i += BATCH) {
      const part = await getJson(`/items?ids=${ids.slice(i, i + BATCH).join(',')}`);
      store.applySteam({ meta: itemPatches(store.all(), part.items || {}) });
    }
  } catch { /* the proxy or Steam is down: the next run picks up where this stopped */ }
  epicBusy = false;
  epicSteamState.busy = false;
  notify();
}

export function startAutoSync() {
  clearInterval(timer);
  syncNow();
  ruSync();
  epicSteamSync();
  timer = setInterval(() => { syncNow(); ruSync(); epicSteamSync(); }, SYNC_EVERY);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - syncState.lastSync > SYNC_EVERY) syncNow();
  });
}

// Recommendation candidates: best-selling Steam games for each tag set.
export const discover = param => getJson(`/discover?sets=${encodeURIComponent(param)}`).then(r => r.items || {});
// The same, only games on sale now (more per tag set): for the Deals page.
export const discoverSale = (param, page = 0) => getJson(`/discover?sale=1${page ? `&page=${page}` : ''}&sets=${encodeURIComponent(param)}`).then(r => r.items || {});

// Ukrainian fan translations among the game's Steam guides and Workshop items.
// Kept for the session so reopening a card does not ask again.
const uaCache = new Map();
export function uaFiles(appId) {
  if (!proxyReady() || !appId) return Promise.resolve(null);
  if (!uaCache.has(appId)) {
    const p = getJson(`/uafiles?appid=${appId}`).then(r => (Array.isArray(r.files) ? r.files : []));
    p.catch(() => uaCache.delete(appId));
    uaCache.set(appId, p);
  }
  return uaCache.get(appId);
}

// Background check of Steam guides / Workshop for Ukrainian fan translations,
// so the "fan translation" filter knows about them. A part of the library per
// sync (UA_SCAN_LIMIT games, a few at a time); the rest on the next syncs.
const UA_SCAN_LIMIT = 40;
const UA_SCAN_PARALLEL = 4;
let scanning = false;
export async function uaScan() {
  if (scanning || !proxyReady()) return;
  scanning = true;
  try {
    await kuliSync();
    const queue = uaCheckQueue(store.all(), Date.now(), UA_SCAN_LIMIT);
    for (let i = 0; i < queue.length; i += UA_SCAN_PARALLEL) {
      const part = queue.slice(i, i + UA_SCAN_PARALLEL);
      const answers = await Promise.all(part.map(e => uaFiles(e.steamAppId).catch(() => null)));
      if (answers.every(a => a === null)) break;   // the proxy or Steam is down: try next time
      const now = Date.now();
      const meta = part.map((e, k) => (answers[k] ? uaCheckPatch(store.get(e.id) || e, answers[k], now) : null)).filter(Boolean);
      store.applySteam({ meta });
    }
  } finally {
    scanning = false;
  }
}

// KULI catalog (its Steam curator) through the proxy: at most every KULI_EVERY.
const KULI_EVERY = 12 * 3600 * 1000;
let kuliAt = 0;
async function kuliSync() {
  if (Date.now() - kuliAt < KULI_EVERY) return;
  try {
    const { apps } = await getJson('/kuli');
    if (!apps || typeof apps !== 'object') return;
    kuliAt = Date.now();
    const meta = kuliPatches(store.all(), apps);
    if (meta.length) store.applySteam({ meta });
  } catch { /* the proxy or Steam is down: next sync tries again */ }
}
