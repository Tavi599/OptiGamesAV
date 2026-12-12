// Local accounts ("profiles") on one device: each has its own entries and
// settings, and may be locked with a PIN. The first account keeps the original
// storage keys, so data saved before profiles existed stays where it was and
// needs no migration. Pure: the registry is a plain object that store.js
// loads and saves. A PIN only keeps others on the same device out of the
// app's screens; the data itself is not encrypted.
export const MAIN_ID = 'main';
export const MAX_PROFILES = 20;
const ID_RE = /^p[a-z0-9]{4,20}$/;

export function profileKeys(id) {
  if (id === MAIN_ID) return { entries: 'ogav.entries.v1', settings: 'ogav.settings.v1', playlog: 'ogav.playlog.v1' };
  return { entries: `ogav.p.${id}.entries.v1`, settings: `ogav.p.${id}.settings.v1`, playlog: `ogav.p.${id}.playlog.v1` };
}

const cleanName = name => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
const HEX_RE = /^[0-9a-f]{32,128}$/;
const cleanPin = pin => (pin && HEX_RE.test(pin.salt ?? '') && HEX_RE.test(pin.hash ?? '') && Number.isInteger(pin.iter) && pin.iter >= 1000 && pin.iter <= 1e7
  ? { salt: pin.salt, hash: pin.hash, iter: pin.iter } : null);

export function sanitizeProfiles(raw) {
  const list = [];
  const seen = new Set();
  for (const p of Array.isArray(raw?.list) ? raw.list : []) {
    const id = p?.id === MAIN_ID || ID_RE.test(p?.id ?? '') ? p.id : null;
    if (!id || seen.has(id) || list.length >= MAX_PROFILES) continue;
    seen.add(id);
    const pin = cleanPin(p.pin);
    list.push(pin ? { id, name: cleanName(p.name), pin } : { id, name: cleanName(p.name) });
  }
  if (!seen.has(MAIN_ID)) list.unshift({ id: MAIN_ID, name: '' });
  const active = seen.has(raw?.active) || raw?.active === MAIN_ID ? raw.active : MAIN_ID;
  return raw?.signedOut === true ? { active, list, signedOut: true } : { active, list };
}

export function newProfileId(rand = Math.random) {
  return 'p' + Math.floor(rand() * 36 ** 8).toString(36).padStart(8, '0');
}

export function addProfile(reg, name, id = newProfileId()) {
  if (reg.list.length >= MAX_PROFILES || reg.list.some(p => p.id === id)) return reg;
  return { ...reg, list: [...reg.list, { id, name: cleanName(name) }] };
}

export function renameProfile(reg, id, name) {
  return { ...reg, list: reg.list.map(p => (p.id === id ? { ...p, name: cleanName(name) } : p)) };
}

// The first list cannot be removed; removing the active one switches to it.
export function removeProfile(reg, id) {
  if (id === MAIN_ID) return reg;
  return { active: reg.active === id ? MAIN_ID : reg.active, list: reg.list.filter(p => p.id !== id) };
}

export function setActive(reg, id) {
  return reg.list.some(p => p.id === id) ? { ...reg, active: id } : reg;
}

// ---- Local sign-up / sign-in ----

export const PIN_MIN = 4;
export const PIN_MAX = 64;
export const PIN_ITER = 150000;

// '' = fine; otherwise an error key for the screen.
export function checkName(reg, name, exceptId = null) {
  const n = cleanName(name);
  if (!n) return 'name.empty';
  if (reg.list.some(p => p.id !== exceptId && p.name.toLocaleLowerCase() === n.toLocaleLowerCase())) return 'name.taken';
  return '';
}
// An empty PIN means "no PIN": the account opens with one click.
export function checkPin(pin, repeat) {
  const p = String(pin ?? '');
  if (!p) return repeat ? 'pin.repeat' : '';
  if (p.length < PIN_MIN || p.length > PIN_MAX) return 'pin.length';
  if (p !== String(repeat ?? '')) return 'pin.repeat';
  return '';
}

const toHex = bytes => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
export const newSalt = (rand = n => globalThis.crypto.getRandomValues(new Uint8Array(n))) => toHex(rand(16));

// PBKDF2-SHA-256 of the PIN (Web Crypto: browsers and Node 20).
export async function hashPin(pin, salt, iter = PIN_ITER) {
  const subtle = globalThis.crypto.subtle;
  const enc = new TextEncoder();
  const key = await subtle.importKey('raw', enc.encode(String(pin).normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  const saltBytes = new Uint8Array(salt.match(/../g).map(h => parseInt(h, 16)));
  return toHex(await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: iter }, key, 256));
}
export async function makePin(pin, salt = newSalt(), iter = PIN_ITER) {
  return pin ? { salt, hash: await hashPin(pin, salt, iter), iter } : null;
}
export async function verifyPin(profile, pin) {
  if (!profile?.pin) return true;
  const hash = await hashPin(pin, profile.pin.salt, profile.pin.iter);
  // Constant-time compare (the hash has a fixed length).
  let diff = hash.length ^ profile.pin.hash.length;
  for (let i = 0; i < hash.length; i++) diff |= hash.charCodeAt(i) ^ profile.pin.hash.charCodeAt(i);
  return diff === 0;
}

export function setPin(reg, id, pin) {
  return { ...reg, list: reg.list.map(p => {
    if (p.id !== id) return p;
    const { pin: _old, ...rest } = p;
    return pin ? { ...rest, pin } : rest;
  }) };
}

// Register: a new account, signed in at once. On a fresh device the empty,
// nameless first account is taken over instead of leaving it unused.
export function register(reg, { name, pin = null, id = newProfileId(), claimMain = false }) {
  if (claimMain) return signIn(setPin(renameProfile(reg, MAIN_ID, name), MAIN_ID, pin), MAIN_ID);
  const next = addProfile(reg, name, id);
  return next === reg ? reg : signIn(setPin(next, id, pin), id);
}
// The fresh-device case of register(): one nameless account without a PIN.
export const canClaimMain = (reg, mainIsEmpty) =>
  mainIsEmpty && reg.list.length === 1 && reg.list[0].id === MAIN_ID && !reg.list[0].name && !reg.list[0].pin;

export function signIn(reg, id) {
  if (!reg.list.some(p => p.id === id)) return reg;
  const { signedOut: _s, ...rest } = reg;
  return { ...rest, active: id };
}
export const signOut = reg => ({ ...reg, signedOut: true });

// The sign-in screen is shown when the person signed out, or when the active
// account has a PIN that was not entered in this browser session.
export function needsSignIn(reg, unlockedId) {
  if (reg.signedOut) return true;
  const cur = reg.list.find(p => p.id === reg.active);
  return Boolean(cur?.pin) && unlockedId !== cur.id;
}

// Google sign-in on the sign-in screen: the account already linked to this
// email (emailOf(id) reads it from that account's settings), else null.
export function accountForEmail(reg, email, emailOf) {
  const e = String(email || '').toLowerCase();
  return (e && reg.list.find(p => String(emailOf(p.id) || '').toLowerCase() === e)?.id) || null;
}
// A name for an account made by Google sign-in: the part before @, unique.
export function nameFromEmail(reg, email) {
  const base = cleanName(String(email || '').split('@')[0]).slice(0, 36) || 'Google';
  for (let i = 1; ; i++) {
    const name = i === 1 ? base : `${base} ${i}`;
    if (!checkName(reg, name)) return name;
  }
}
