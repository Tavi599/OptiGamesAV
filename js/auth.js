// Sign-in screen for local accounts: pick an account, enter its PIN, or
// register a new one. Shown instead of the app while nobody is signed in.
// Accounts live in this browser only (profiles.js); the page reloads after
// signing in, because the store reads one account at start.
import { t } from './i18n.js';
import { esc } from './logic.js';
import { icon } from './ui.js';
import { store } from './store.js';
import { MAIN_ID, PIN_MAX, checkName, checkPin, makePin, verifyPin, register, signIn, canClaimMain, accountForEmail, nameFromEmail } from './profiles.js';
import { driveReady, googleIdentity } from './gdrive.js';

export const accountName = p => p.name || (p.id === MAIN_ID ? t('prof.main') : '…');

let mode = null; // 'pick' | 'pin' | 'register'
let pinFor = null;
let error = '';

const linkedEmail = id => store.profileSettings(id).google?.email || '';
const googleBtn = () => (driveReady()
  ? `<div class="auth-or muted small">${esc(t('auth.or'))}</div>
     <button type="button" class="btn" id="auth-google">${icon('globe')}${esc(t('gd.signIn'))}</button>
     <p class="small muted">${esc(t('auth.google.hint'))}</p>` : '');

const go = reg => { store.setProfiles(reg); location.replace(location.pathname + location.search); };

export function renderAuth(root, start = null) {
  const reg = store.profiles();
  if (!mode) {
    const cur = reg.list.find(p => p.id === reg.active);
    // Locked, not signed out: straight to the PIN of the last account.
    if (!start && !reg.signedOut && cur?.pin) { mode = 'pin'; pinFor = cur.id; }
    else mode = start || (store.freshDevice() ? 'register' : 'pick');
  }
  if (mode === 'pin' && !reg.list.some(p => p.id === pinFor)) mode = 'pick';
  const fresh = store.freshDevice();
  let body = '';
  if (mode === 'pick') {
    body = `<h1>${esc(t('auth.who'))}</h1>
      <div class="auth-list">${reg.list.map(p => `<button type="button" class="auth-acc" data-id="${esc(p.id)}">
        ${icon('user')}<span>${esc(accountName(p))}${linkedEmail(p.id) ? `<small class="muted">${esc(linkedEmail(p.id))}</small>` : ''}</span>${p.pin ? `<span class="muted small">${esc(t('auth.locked'))}</span>` : ''}</button>`).join('')}</div>
      ${error ? `<p class="err" role="alert">${esc(t('auth.err.' + error))}</p>` : ''}
      <button type="button" class="btn primary" id="auth-reg">${icon('plus')}${esc(t('auth.register'))}</button>
      ${googleBtn()}`;
  } else if (mode === 'pin') {
    const p = reg.list.find(x => x.id === pinFor);
    body = `<h1>${esc(accountName(p))}</h1>
      <label class="auth-field">${esc(t('auth.pin'))}
        <input class="inp" id="auth-pin" type="password" autocomplete="current-password" maxlength="${PIN_MAX}"></label>
      ${error ? `<p class="err" role="alert">${esc(t('auth.err.' + error))}</p>` : ''}
      <div class="row-btns"><button type="button" class="btn primary" id="auth-go">${esc(t('auth.signIn'))}</button>
      <button type="button" class="btn ghost" id="auth-back">${esc(t('auth.back'))}</button></div>`;
  } else {
    body = `<h1>${esc(t(fresh ? 'auth.welcome' : 'auth.register'))}</h1>
      ${fresh ? `<p class="muted">${esc(t('auth.welcome.text'))}</p>` : ''}
      <label class="auth-field">${esc(t('auth.name'))}
        <input class="inp" id="auth-name" maxlength="40" autocomplete="username" placeholder="${esc(t('prof.name.ph'))}"></label>
      <label class="auth-field">${esc(t('auth.newPin'))}
        <input class="inp" id="auth-pin" type="password" autocomplete="new-password" maxlength="${PIN_MAX}"></label>
      <label class="auth-field">${esc(t('auth.repeatPin'))}
        <input class="inp" id="auth-pin2" type="password" autocomplete="new-password" maxlength="${PIN_MAX}"></label>
      <p class="small muted">${esc(t('auth.pin.hint'))}</p>
      ${error ? `<p class="err" role="alert">${esc(t('auth.err.' + error))}</p>` : ''}
      <div class="row-btns"><button type="button" class="btn primary" id="auth-create">${esc(t('auth.create'))}</button>
      ${fresh
        ? `<button type="button" class="btn ghost" id="auth-skip">${esc(t('auth.skip'))}</button>`
        : `<button type="button" class="btn ghost" id="auth-back">${esc(t('auth.back'))}</button>`}</div>
      ${fresh ? googleBtn() : ''}`;
  }
  root.innerHTML = `<section class="auth">${body}<p class="small muted auth-note">${esc(t('auth.note'))} <a href="privacy.html">${esc(t('privacy'))}</a></p></section>`;

  const q = sel => root.querySelector(sel);
  const redraw = () => renderAuth(root);
  root.querySelectorAll('.auth-acc').forEach(b => b.onclick = () => {
    const p = reg.list.find(x => x.id === b.dataset.id);
    if (!p) return;
    if (p.pin && store.unlockedId() !== p.id) { mode = 'pin'; pinFor = p.id; error = ''; redraw(); q('#auth-pin')?.focus(); return; }
    go(signIn(reg, p.id));
  });
  if (q('#auth-reg')) q('#auth-reg').onclick = () => { mode = 'register'; error = ''; redraw(); q('#auth-name')?.focus(); };
  if (q('#auth-back')) q('#auth-back').onclick = () => { mode = 'pick'; error = ''; redraw(); };
  if (q('#auth-skip')) q('#auth-skip').onclick = () => go(signIn(reg, reg.active));

  const tryPin = async () => {
    const p = reg.list.find(x => x.id === pinFor);
    if (!(await verifyPin(p, q('#auth-pin').value))) { error = 'wrongPin'; redraw(); q('#auth-pin')?.focus(); return; }
    store.setUnlocked(p.id);
    go(signIn(reg, p.id));
  };
  const create = async () => {
    const name = q('#auth-name').value;
    const pin = q('#auth-pin').value;
    error = checkName(reg, name) || checkPin(pin, q('#auth-pin2').value);
    if (error) { error = error.replace('.', '_'); redraw(); return; }
    const claimMain = canClaimMain(reg, reg.active === MAIN_ID && store.all().length === 0);
    const next = register(reg, { name, pin: await makePin(pin), claimMain });
    if (next === reg) { error = 'full'; redraw(); return; }
    // A new account starts in the same language as this screen.
    if (!claimMain) store.seedProfile(next.active, { lang: store.settings.lang });
    store.setUnlocked(next.active);
    go(next);
  };
  // Google: open the account linked to this email, or make one and link it.
  // Its list then comes down from Google Drive on start.
  const withGoogle = async () => {
    let g;
    try { g = await googleIdentity(); } catch (e) { error = 'google_' + (e.message === 'network' || e.message === 'not_ready' ? e.message : 'denied'); redraw(); return; }
    let id = accountForEmail(reg, g.email, x => linkedEmail(x));
    let next = id ? signIn(reg, id) : null;
    if (!next) {
      const claimMain = canClaimMain(reg, reg.active === MAIN_ID && store.all().length === 0);
      next = register(reg, { name: nameFromEmail(reg, g.email), claimMain });
      if (next === reg) { error = 'full'; redraw(); return; }
      id = next.active;
      if (!claimMain) store.seedProfile(id, { lang: store.settings.lang });
    }
    store.patchProfileSettings(id, { google: { email: g.email }, googleToken: g.token });
    store.setUnlocked(id);
    go(next);
  };
  if (q('#auth-google')) q('#auth-google').onclick = withGoogle;
  if (q('#auth-go')) q('#auth-go').onclick = tryPin;
  if (q('#auth-create')) q('#auth-create').onclick = create;
  root.querySelectorAll('.auth input').forEach(inp => inp.onkeydown = e => {
    if (e.key !== 'Enter') return;
    if (mode === 'pin') tryPin(); else create();
  });
}
