// Steam sync runner: talks to the proxy, hands the answers to the pure plan
// in steamsync.js and applies it to the store. Runs on start, every
// SYNC_EVERY while the app is open, and when the tab comes back after a while.
import { PROXY_URL, SYNC_EVERY } from './config.js';
import { planSync, idsNeedingItems } from './steamsync.js';
import { store } from './store.js';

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

async function getJson(path) {
  const res = await fetch(proxyUrl() + path, { headers: { accept: 'application/json' } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || 'other'), { code: body.error || 'other' });
  return body;
}

export function syncNow() {
  const profile = store.settings.steamProfile;
  if (!profile || !proxyReady()) return Promise.resolve(null);
  if (running) return running;
  syncState.busy = true; syncState.error = ''; notify();
  running = (async () => {
    try {
      const { steamId, games } = await getJson(`/owned?profile=${encodeURIComponent(profile)}`);
      if (steamId && steamId !== store.settings.steamId) store.setSetting('steamId', steamId);
      const now = Date.now();
      const need = idsNeedingItems(store.all(), games, now);
      const items = {};
      for (let i = 0; i < need.length; i += BATCH) {
        const part = await getJson(`/items?ids=${need.slice(i, i + BATCH).join(',')}`);
        Object.assign(items, part.items || {});
      }
      const plan = planSync(store.all(), games, items, now);
      store.applySteam(plan);
      syncState.result = { added: plan.add.length, updated: plan.meta.length };
      syncState.lastSync = now;
      store.setSetting('steamLastSync', now);
    } catch (e) {
      syncState.error = e.code || 'other';
    } finally {
      syncState.busy = false; running = null; notify();
    }
    return syncState.result;
  })();
  return running;
}

let timer = 0;
export function startAutoSync() {
  clearInterval(timer);
  syncNow();
  timer = setInterval(syncNow, SYNC_EVERY);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - syncState.lastSync > SYNC_EVERY) syncNow();
  });
}
