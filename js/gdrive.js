// The list in the person's own Google Drive (hidden app folder, only this app
// sees it). Sign-in is Google Identity Services in the browser: no server of
// ours sees the token. The access token lives about an hour; it is kept in
// the list's settings so a reload or a list switch does not ask again.
import { GOOGLE_CLIENT_ID, DRIVE_EVERY } from './config.js';
import { store } from './store.js';
import { CLOUD_FILE, makeCloud, readCloud, needsUpload, ignoredNeedsUpload } from './cloud.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.appdata openid email';
const API = 'https://www.googleapis.com';

export const driveReady = () => Boolean(GOOGLE_CLIENT_ID);
export const driveState = { busy: false, error: '', lastSync: store.settings.driveLastSync || 0 };
const listeners = new Set();
export const onDriveState = fn => listeners.add(fn);
const tell = () => listeners.forEach(fn => fn(driveState));

export const driveAccount = () => store.settings.google || null;   // { email }
const token = () => {
  const t = store.settings.googleToken;
  return t && t.exp > Date.now() + 60_000 ? t.value : '';
};
export const driveSignedIn = () => Boolean(token());

let gisPromise = null;
function loadGis() {
  if (globalThis.google?.accounts?.oauth2) return Promise.resolve();
  gisPromise ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = resolve;
    s.onerror = () => { gisPromise = null; reject(new Error('gis')); };
    document.head.appendChild(s);
  });
  return gisPromise;
}

// Must run from a click: Google opens a small window.
export async function signIn() {
  if (!driveReady()) return;
  driveState.error = '';
  try { await loadGis(); } catch { driveState.error = 'network'; tell(); return; }
  const acc = driveAccount();
  const client = google.accounts.oauth2.initTokenClient({
    client_id: GOOGLE_CLIENT_ID,
    scope: SCOPE,
    login_hint: acc?.email || undefined,
    callback: async res => {
      if (res.error || !res.access_token) { driveState.error = 'denied'; tell(); return; }
      store.setSetting('googleToken', { value: res.access_token, exp: Date.now() + (Number(res.expires_in) || 3600) * 1000 });
      try {
        const me = await call(`${API}/oauth2/v3/userinfo`);
        // Another account than the one this list belongs to: keep both apart.
        if (acc?.email && me.email && me.email !== acc.email) {
          store.setSetting('googleToken', null);
          driveState.error = 'other_account'; tell(); return;
        }
        store.setSetting('google', { email: String(me.email || '') });
      } catch { /* the email is only for display */ }
      syncDrive();
    },
    error_callback: () => { driveState.error = 'denied'; tell(); },
  });
  client.requestAccessToken({ prompt: acc ? '' : 'select_account' });
}

// Sign-in screen: "Sign in with Google" before any account is open. Gets a
// token and the email without touching the store; the caller picks (or
// creates) the local account linked to that email. Must run from a click.
export async function googleIdentity() {
  if (!driveReady()) throw new Error('not_ready');
  await loadGis().catch(() => { throw new Error('network'); });
  const res = await new Promise((resolve, reject) => {
    google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPE,
      callback: r => (r.error || !r.access_token ? reject(new Error('denied')) : resolve(r)),
      error_callback: () => reject(new Error('denied')),
    }).requestAccessToken({ prompt: 'select_account' });
  });
  const me = await fetch(`${API}/oauth2/v3/userinfo`, { headers: { Authorization: `Bearer ${res.access_token}` } })
    .then(r => (r.ok ? r.json() : Promise.reject(new Error('network'))));
  if (!me.email) throw new Error('denied');
  return { email: String(me.email), token: { value: res.access_token, exp: Date.now() + (Number(res.expires_in) || 3600) * 1000 } };
}

export function signOut() {
  const t = token();
  if (t && globalThis.google?.accounts?.oauth2) google.accounts.oauth2.revoke(t, () => {});
  store.setSetting('googleToken', null);
  store.setSetting('google', null);
  remoteCopy = null;
  driveState.error = ''; tell();
}

async function call(url, init = {}) {
  const res = await fetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${token()}` } });
  if (res.status === 401) { store.setSetting('googleToken', null); throw new Error('expired'); }
  if (!res.ok) throw new Error('http');
  return res.status === 204 ? null : res.json();
}

async function findFile() {
  const q = encodeURIComponent(`name='${CLOUD_FILE}' and trashed=false`);
  const r = await call(`${API}/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id)&pageSize=1`);
  return r.files?.[0]?.id || '';
}

async function upload(fileId, body) {
  const json = JSON.stringify(body);
  if (fileId) {
    await call(`${API}/upload/drive/v3/files/${fileId}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: json });
    return fileId;
  }
  const meta = { name: CLOUD_FILE, parents: ['appDataFolder'], mimeType: 'application/json' };
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
  form.append('file', new Blob([json], { type: 'application/json' }));
  const r = await call(`${API}/upload/drive/v3/files?uploadType=multipart&fields=id`, { method: 'POST', body: form });
  return r.id;
}

let remoteCopy = null;    // last { entries, collections } seen on Drive
let fileId = '';
let running = null;

// Pull the Drive copy, merge it in, push back what the device has newer.
export function syncDrive() {
  if (!driveSignedIn()) return Promise.resolve();
  if (running) return running;
  driveState.busy = true; driveState.error = ''; tell();
  running = (async () => {
    try {
      fileId ||= await findFile();
      if (fileId) {
        const data = readCloud(await call(`${API}/drive/v3/files/${fileId}?alt=media`));
        if (data) {
          remoteCopy = data;
          store.importMany(data.entries);
          const have = new Set(store.settings.collections.map(c => c.id));
          const extra = data.collections.filter(c => c?.id && !have.has(c.id));
          if (extra.length) store.setCollections([...store.settings.collections, ...extra]);
          store.mergeIgnored(data.ignored);
          if (data.settings.steamProfile && !store.settings.steamProfile) store.setSetting('steamProfile', data.settings.steamProfile);
        }
      }
      await pushIfNeeded();
      driveState.lastSync = Date.now();
      store.setSetting('driveLastSync', driveState.lastSync);
    } catch (e) {
      driveState.error = e.message === 'expired' ? 'expired' : 'network';
    } finally {
      driveState.busy = false; running = null; tell();
    }
  })();
  return running;
}

async function pushIfNeeded() {
  const local = store.all();
  const cols = store.settings.collections;
  if (remoteCopy && !needsUpload(local, remoteCopy.entries, cols, remoteCopy.collections) && !ignoredNeedsUpload(store.settings.ignored, remoteCopy.ignored)) return;
  const body = makeCloud(local, cols, store.settings);
  fileId = await upload(fileId, body);
  remoteCopy = readCloud(JSON.parse(JSON.stringify(body)));
}

let pushTimer = 0;
export function startDriveSync() {
  if (!driveReady()) return;
  if (driveSignedIn()) syncDrive();
  // Edits go up a few seconds after the last change.
  store.onChange(() => {
    if (!driveSignedIn() || running) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => syncDrive(), 4000);
  });
  setInterval(() => { if (driveSignedIn() && document.visibilityState === 'visible') syncDrive(); }, DRIVE_EVERY);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && driveSignedIn()) syncDrive(); });
}
