// App shell: header, navigation, language switch, backup menu, redraws.
import { t, setLang, getLang, LANGS } from './i18n.js';
import { esc, makeBackup, readBackup } from './logic.js';
import { icon, toast } from './ui.js';
import { store } from './store.js';
import { startSelects } from './select.js';
import { renderLibrary, applyViewFromAddress } from './views.js';
import { renderPriority, renderCollections, renderStats, renderRecs } from './pages.js';
import { renderDeals } from './dealsview.js';

// Screens by address: #priority, #collections, #stats, #recs, #deals, anything else = library.
const ROUTES = { priority: renderPriority, collections: renderCollections, stats: renderStats, recs: renderRecs, deals: renderDeals };
const route = () => (location.hash.replace(/^#\/?/, '') in ROUTES ? location.hash.replace(/^#\/?/, '') : 'library');
const renderPage = () => (ROUTES[route()] || renderLibrary)(app);
import { syncNow, startAutoSync, onSyncState, syncState, proxyReady, familyState, familyToken, epicSteamSync, epicSteamState } from './steam.js';
import { tokenFromInput, tokenInfo } from './steamsync.js';
import { parseEpicFiles, planEpicImport } from './epic.js';
import { driveReady, driveState, onDriveState, driveAccount, driveSignedIn, signIn, signOut, syncDrive, startDriveSync } from './gdrive.js';
import { RU_CURATORS, ignoredList } from './ru.js';
import { MAIN_ID, PIN_MAX, renameProfile, removeProfile, setActive, checkName, checkPin, makePin, verifyPin, setPin, signOut as signOutLocal, needsSignIn } from './profiles.js';
import { renderAuth, accountName } from './auth.js';

setLang(store.settings.lang);

const top = document.getElementById('top');
// Phones: sections as a tab bar at the bottom (the top nav does not fit).
const tabs = document.createElement('nav');
tabs.className = 'tabs';
document.body.append(tabs);
const SECTIONS = [['library', '#', 'nav.library', 'grid'], ['priority', '#priority', 'nav.priority', 'queue'], ['collections', '#collections', 'nav.collections', 'bookmark'], ['stats', '#stats', 'nav.stats', 'chart'], ['recs', '#recs', 'nav.recommendations', 'spark'], ['deals', '#deals', 'nav.deals', 'tag']];
function renderTabs() {
  tabs.setAttribute('aria-label', t('nav.tabs'));
  tabs.innerHTML = SECTIONS.map(([r, href, key, ic]) =>
    `<a href="${href}"${route() === r ? ' class="on" aria-current="page"' : ''}>${icon(ic)}<span>${esc(t(key))}</span></a>`).join('');
}
const app = document.getElementById('app');

function renderTop() {
  document.documentElement.lang = getLang();
  document.title = t('brand');
  document.querySelector('.skip').textContent = t('skip');
  top.innerHTML = `
    <span class="histnav">
      <button type="button" class="rb sm" id="nav-back" title="${esc(t('nav.back'))}" aria-label="${esc(t('nav.back'))}">${icon('back')}</button>
      <button type="button" class="rb sm" id="nav-fwd" title="${esc(t('nav.forward'))}" aria-label="${esc(t('nav.forward'))}">${icon('forward')}</button>
    </span>
    <a class="logo" href="./">${icon('game', 'logo-mark')}<b>${esc(t('brand.short'))}</b><span class="muted small logo-sub">Auto Vault</span></a>
    <nav class="nav" aria-label="${esc(t('nav.library'))}">
      ${SECTIONS.map(([r, href, key, ic]) =>
        `<a href="${href}" title="${esc(t(key))}"${route() === r ? ' class="on" aria-current="page"' : ''}>${icon(ic)}<span>${esc(t(key))}</span></a>`).join('')}
    </nav>
    <span class="grow"></span>
    <label class="field lang lang-d">${icon('globe')}<select id="lang" aria-label="${esc(t('language'))}">
      ${LANGS.map(([code, name]) => `<option value="${code}"${code === getLang() ? ' selected' : ''}>${esc(name)}</option>`).join('')}
    </select></label>
    <details class="dd acc-dd"><summary class="rb acc-btn${driveAccount() ? ' on' : ''}" title="${esc(t('acc.title'))}" aria-label="${esc(t('acc.title'))}">${icon('user')}${store.profiles().list.length > 1 || activeProfile().name ? `<span class="acc-name">${esc(accountName(activeProfile()))}</span>` : ''}</summary>
      <div class="pop menu">
        <div class="steam-box" id="google-box"></div>
        <hr>
        <div class="steam-box" id="prof-box"></div>
      </div>
    </details>
    <details class="dd menu-dd"><summary class="rb" aria-label="${esc(t('menu'))}">${icon('menu')}</summary>
      <div class="pop menu">
        <label class="field lang lang-m">${icon('globe')}<select id="lang2" aria-label="${esc(t('language'))}">
          ${LANGS.map(([code, name]) => `<option value="${code}"${code === getLang() ? ' selected' : ''}>${esc(name)}</option>`).join('')}
        </select></label>
        <div class="steam-box" id="steam-box"></div>
        <hr>
        <div class="steam-box" id="family-box"></div>
        <hr>
        <div class="steam-box" id="epic-box"></div>
        <hr>
        <div class="steam-box" id="offers-box"></div>
        <hr>
        <button type="button" id="export">${icon('download')}${esc(t('menu.export'))}</button>
        <button type="button" id="import">${icon('upload')}${esc(t('menu.import'))}</button>
      </div>
    </details>`;
  for (const id of ['#lang', '#lang2']) top.querySelector(id).onchange = e => {
    store.setSetting('lang', e.target.value);
    setLang(e.target.value);
    renderAll();
  };
  renderProfileBox();
  renderGoogleBox();
  renderSteamBox();
  renderFamilyBox();
  renderEpicBox();
  renderOffersBox();
  top.querySelector('#export').onclick = exportBackup;
  // Installed app (no browser bar): its own back / forward buttons.
  top.querySelector('#nav-back').onclick = () => history.back();
  top.querySelector('#nav-fwd').onclick = () => history.forward();
  top.querySelector('#import').onclick = importBackup;
}

// Local accounts on this device: switch, sign out, register, rename, PIN,
// delete. Switching reloads the page, because the store reads one account at
// start; an account with a PIN asks for it on the sign-in screen.
const activeProfile = () => store.profiles().list.find(p => p.id === store.profiles().active);
let profEdit = null; // null | 'rename' | 'pin'
let profConfirm = false;
let profErr = '';
function renderProfileBox() {
  const box = top.querySelector('#prof-box');
  if (!box) return;
  const reg = store.profiles();
  const cur = activeProfile();
  let form = '';
  if (profEdit === 'rename') {
    form = `<input class="inp" id="prof-name" maxlength="40" placeholder="${esc(t('prof.name.ph'))}" aria-label="${esc(t('auth.name'))}" value="${esc(cur.name || accountName(cur))}">`;
  } else if (profEdit === 'pin') {
    form = `${cur.pin ? `<input class="inp" id="prof-old" type="password" autocomplete="current-password" maxlength="${PIN_MAX}" placeholder="${esc(t('auth.oldPin'))}" aria-label="${esc(t('auth.oldPin'))}">` : ''}
      <input class="inp" id="prof-pin" type="password" autocomplete="new-password" maxlength="${PIN_MAX}" placeholder="${esc(t('auth.newPin'))}" aria-label="${esc(t('auth.newPin'))}">
      <input class="inp" id="prof-pin2" type="password" autocomplete="new-password" maxlength="${PIN_MAX}" placeholder="${esc(t('auth.repeatPin'))}" aria-label="${esc(t('auth.repeatPin'))}">
      <p class="small muted">${esc(t(cur.pin ? 'auth.pin.change' : 'auth.pin.hint'))}</p>`;
  }
  box.innerHTML = `<b>${esc(t('prof.title'))}</b>
    <select class="inp" id="prof-sel" aria-label="${esc(t('prof.active'))}">
      ${reg.list.map(p => `<option value="${esc(p.id)}"${p.id === reg.active ? ' selected' : ''}>${esc(accountName(p))}${p.pin ? ' 🔒' : ''}</option>`).join('')}
    </select>
    ${profEdit
      ? `${form}${profErr ? `<p class="err" role="alert">${esc(t('auth.err.' + profErr))}</p>` : ''}
         <div class="row"><button type="button" class="btn sm primary" id="prof-save">${esc(t('prof.save'))}</button>
         <button type="button" class="btn sm ghost" id="prof-cancel">${esc(t('prof.cancel'))}</button></div>`
      : `<div class="row"><button type="button" class="btn sm" id="prof-new">${esc(t('auth.register'))}</button>
         <button type="button" class="btn sm ghost" id="prof-out">${esc(t('auth.signOut'))}</button></div>
         <div class="row"><button type="button" class="btn sm ghost" id="prof-ren">${esc(t('prof.rename'))}</button>
         <button type="button" class="btn sm ghost" id="prof-pinbtn">${esc(t(cur.pin ? 'auth.pin.edit' : 'auth.pin.set'))}</button>
         ${cur.id !== MAIN_ID ? `<button type="button" class="btn sm ghost${profConfirm ? ' danger' : ''}" id="prof-del">${esc(t(profConfirm ? 'prof.confirm' : 'prof.delete'))}</button>` : ''}</div>`}
    <p class="small muted">${esc(t('prof.hint'))}</p>`;
  const go = (reg2, hash = '') => { store.setProfiles(reg2); location.replace(location.pathname + location.search + hash); location.reload(); };
  const reopen = () => { renderProfileBox(); top.querySelector('.acc-dd').open = true; };
  box.querySelector('#prof-sel').onchange = e => go(setActive(reg, e.target.value));
  const q = sel => box.querySelector(sel);
  const edit = what => () => { profEdit = what; profConfirm = false; profErr = ''; reopen(); box.querySelector('input')?.focus(); };
  if (q('#prof-new')) q('#prof-new').onclick = () => go(signOutLocal(reg), '#signup');
  if (q('#prof-out')) q('#prof-out').onclick = () => { store.setUnlocked(''); go(signOutLocal(reg)); };
  if (q('#prof-ren')) q('#prof-ren').onclick = edit('rename');
  if (q('#prof-pinbtn')) q('#prof-pinbtn').onclick = edit('pin');
  if (q('#prof-cancel')) q('#prof-cancel').onclick = () => { profEdit = null; profErr = ''; reopen(); };
  if (q('#prof-del')) q('#prof-del').onclick = () => {
    if (!profConfirm) { profConfirm = true; reopen(); return; }
    go(removeProfile(reg, cur.id));
  };
  const save = async () => {
    if (profEdit === 'rename') {
      const name = q('#prof-name').value;
      profErr = (checkName(reg, name, cur.id) || '').replace('.', '_');
      if (profErr) { reopen(); return; }
      store.setProfiles(renameProfile(reg, cur.id, name)); profEdit = null; renderTop(); top.querySelector('.acc-dd').open = true;
      return;
    }
    if (cur.pin && !(await verifyPin(cur, q('#prof-old').value))) { profErr = 'wrongPin'; reopen(); return; }
    const pin = q('#prof-pin').value;
    profErr = (checkPin(pin, q('#prof-pin2').value) || '').replace('.', '_');
    if (profErr) { reopen(); return; }
    store.setProfiles(setPin(reg, cur.id, await makePin(pin)));
    store.setUnlocked(cur.id);
    profEdit = null;
    toast(t(pin ? 'auth.pin.saved' : 'auth.pin.removed'));
    renderTop(); top.querySelector('.acc-dd').open = true;
  };
  if (q('#prof-save')) q('#prof-save').onclick = save;
  box.querySelectorAll('input').forEach(inp => inp.onkeydown = e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') { profEdit = null; reopen(); } });
}

// Google account of this list: sign-in, state, "sync now".
function renderGoogleBox() {
  const box = top.querySelector('#google-box');
  if (!box) return;
  const acc = driveAccount();
  const st = driveState;
  let status = '';
  if (!driveReady()) status = `<p class="small muted">${esc(t('gd.notReady'))}</p>`;
  else if (st.busy) status = `<p class="small muted">${esc(t('gd.syncing'))}</p>`;
  else if (st.error) status = `<p class="err">${esc(t('gd.err.' + st.error) === 'gd.err.' + st.error ? t('steam.err.other') : t('gd.err.' + st.error))}</p>`;
  else if (acc && driveSignedIn() && st.lastSync) status = `<p class="small muted">${esc(t('gd.synced', { time: fmtTime(st.lastSync) }))}</p>`;
  else if (acc && !driveSignedIn()) status = `<p class="small muted">${esc(t('gd.paused'))}</p>`;
  box.innerHTML = `<b>${esc(t('gd.title'))}</b>
    ${acc
      ? `<span class="small muted">${esc(acc.email || '')}</span>
         <div class="row">${driveSignedIn()
           ? `<button type="button" class="btn sm" id="gd-sync" ${st.busy ? 'disabled' : ''}>${esc(t('steam.syncNow'))}</button>`
           : `<button type="button" class="btn sm primary" id="gd-in">${esc(t('gd.resume'))}</button>`}
         <button type="button" class="btn sm ghost" id="gd-out">${esc(t('gd.signOut'))}</button></div>`
      : `<div class="row"><button type="button" class="btn sm primary" id="gd-in" ${driveReady() ? '' : 'disabled'}>${esc(t('gd.link'))}</button></div>`}
    ${status}
    <p class="small muted">${esc(t(acc ? 'gd.hint' : 'gd.link.hint'))} <a href="privacy.html">${esc(t('privacy'))}</a></p>`;
  const q = sel => box.querySelector(sel);
  if (q('#gd-in')) q('#gd-in').onclick = () => signIn();
  if (q('#gd-out')) q('#gd-out').onclick = () => { signOut(); renderGoogleBox(); };
  if (q('#gd-sync')) q('#gd-sync').onclick = () => syncDrive();
}
onDriveState(() => { renderGoogleBox(); top.querySelector('.acc-btn')?.classList.toggle('on', Boolean(driveAccount())); });

const fmtTime = ms => new Date(ms).toLocaleString(getLang() === 'uk' ? 'uk-UA' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// Steam block in the menu: profile link, state, "sync now".
function renderSteamBox() {
  const box = top.querySelector('#steam-box');
  if (!box) return;
  const profile = store.settings.steamProfile || '';
  const st = syncState;
  let status = '';
  if (!proxyReady()) status = `<p class="small muted">${esc(t('steam.noProxy'))}</p>`;
  else if (st.busy) status = `<p class="small muted">${esc(t('steam.syncing'))}</p>`;
  else if (st.error) {
    const key = 'steam.err.' + st.error;
    status = `<p class="err">${esc(t(key) === key ? t('steam.err.other') : t(key))}</p>`;
  }
  else if (profile && st.lastSync) status = `<p class="small muted">${esc(t('steam.synced', { time: fmtTime(st.lastSync) }))}</p>`;
  box.innerHTML = `<b>${esc(t('steam.title'))}</b>
    ${profile
      ? `<span class="small muted">${esc(profile)}</span>
         <div class="row"><button type="button" class="btn sm" id="steam-sync" ${st.busy || !proxyReady() ? 'disabled' : ''}>${esc(t('steam.syncNow'))}</button>
         <button type="button" class="btn sm ghost" id="steam-off">${esc(t('steam.disconnect'))}</button></div>`
      : `<input class="inp" id="steam-profile" placeholder="${esc(t('steam.profile.ph'))}" aria-label="${esc(t('steam.profile'))}">
         <div class="row"><button type="button" class="btn sm primary" id="steam-on">${esc(t('steam.connect'))}</button></div>`}
    ${status}
    <p class="small muted">${esc(t('steam.hint'))}</p>`;
  const on = box.querySelector('#steam-on');
  if (on) on.onclick = () => {
    const v = box.querySelector('#steam-profile').value.trim();
    if (!v) return;
    store.setSetting('steamProfile', v);
    renderSteamBox();
    syncNow();
  };
  const off = box.querySelector('#steam-off');
  if (off) off.onclick = () => { store.setSetting('steamProfile', ''); store.setSetting('steamId', ''); renderSteamBox(); };
  const sync = box.querySelector('#steam-sync');
  if (sync) sync.onclick = () => syncNow();
}

// Steam family library: the person pastes their own short-lived Steam web
// token; it stays on this device and is dropped when it expires.
const TOKEN_PAGE = 'https://store.steampowered.com/';
function renderFamilyBox() {
  const box = top.querySelector('#family-box');
  if (!box) return;
  const tok = familyToken();
  const fs = familyState;
  let status = '';
  if (syncState.busy && tok) status = `<p class="small muted">${esc(t('steam.syncing'))}</p>`;
  else if (fs.error) {
    const key = 'family.err.' + fs.error;
    status = `<p class="err">${esc(t(key) === key ? t('steam.err.other') : t(key))}</p>`;
  }
  if (fs.lastSync) status += `<p class="small muted">${esc(t('family.synced', { n: fs.count, time: fmtTime(fs.lastSync) }))}</p>`;
  box.innerHTML = `<b>${esc(t('family.title'))}${fs.name ? ` · ${esc(fs.name)}` : ''}</b>
    ${tok
      ? `<span class="small muted">${esc(t('family.tokenUntil', { time: fmtTime(tok.exp) }))}</span>
         <div class="row"><button type="button" class="btn sm" id="family-sync" ${syncState.busy ? 'disabled' : ''}>${esc(t('steam.syncNow'))}</button>
         <button type="button" class="btn sm ghost" id="family-off">${esc(t('family.forget'))}</button></div>`
      : `<ol class="small">
           <li>${esc(t('family.step1'))}</li>
           <li><a href="${TOKEN_PAGE}" target="_blank" rel="noopener noreferrer">${esc(t('family.step2'))}</a></li>
           <li>${esc(t('family.step3'))}</li>
           <li>${esc(t('family.step4'))}</li>
         </ol>
         <textarea class="inp" id="family-token" spellcheck="false" autocomplete="off" placeholder="${esc(t('family.token.ph'))}" aria-label="${esc(t('family.token'))}"></textarea>
         <div class="row"><button type="button" class="btn sm primary" id="family-on" ${proxyReady() ? '' : 'disabled'}>${esc(t('family.load'))}</button></div>`}
    ${status}
    <p class="small muted">${esc(t('family.hint'))}</p>`;
  const on = box.querySelector('#family-on');
  if (on) on.onclick = () => {
    const token = tokenFromInput(box.querySelector('#family-token').value);
    const info = token && tokenInfo(token);
    // On an error the pasted text stays in the field, so it can be checked.
    const fail = code => { const v = box.querySelector('#family-token').value; familyState.error = code; renderFamilyBox(); box.querySelector('#family-token').value = v; };
    if (!info) return fail('bad_token');
    if (info.exp && info.exp < Date.now()) return fail('token_expired');
    familyState.error = '';
    store.setSetting('familyToken', token);
    renderFamilyBox();
    syncNow();
  };
  const off = box.querySelector('#family-off');
  if (off) off.onclick = () => { store.setSetting('familyToken', ''); renderFamilyBox(); };
  const sync = box.querySelector('#family-sync');
  if (sync) sync.onclick = () => syncNow();
}

// Recommendations and deals: hide games by Russian developers; the ignore list.
// Epic Games library from a file Heroic Games Launcher (or Legendary) keeps:
// Epic has no public API for it. Imported games never overwrite what the
// person set, and a game already in the list under the same title is skipped.
const HEROIC_URL = 'https://heroicgameslauncher.com/';
const HEROIC_DIR = '%APPDATA%\\heroic\\store_cache';
// Legendary's per-game files: they carry release dates (Heroic's list file does not).
const EPIC_META_DIR = '%APPDATA%\\heroic\\legendaryConfig\\legendary\\metadata';
let epicResult = null; // null | { bad } | { added, dupes, known, at }
function renderEpicBox() {
  const box = top.querySelector('#epic-box');
  if (!box) return;
  const r = epicResult;
  let status = '';
  if (r?.bad) status = `<p class="err">${esc(t('epic.bad'))}</p>`;
  else if (r) status = `<p class="small muted">${esc(t('epic.done', { n: r.added, d: r.dupes, k: r.known, time: fmtTime(r.at) }))}</p>`;
  if (epicSteamState.busy) status += `<p class="small muted">${esc(t('epic.steamLookup', { n: epicSteamState.done, total: epicSteamState.total }))}</p>`;
  box.innerHTML = `<b>${esc(t('epic.title'))}</b>
    <span class="small"><b>${esc(t('epic.inHeroic'))}</b></span>
    <ol class="small">
      <li>${esc(t('epic.h1'))} <a href="${HEROIC_URL}" target="_blank" rel="noopener noreferrer">heroicgameslauncher.com</a></li>
      <li>${esc(t('epic.h2'))}</li>
      <li>${esc(t('epic.h3'))}</li>
    </ol>
    <span class="small"><b>${esc(t('epic.onSite'))}</b></span>
    <ol class="small">
      <li>${esc(t('epic.s1'))}</li>
      <li>${esc(t('epic.s2'))}</li>
      <li>${esc(t('epic.s3'))}</li>
      <li>${esc(t('epic.s4'))}</li>
    </ol>
    <div class="row"><button type="button" class="btn sm" id="epic-copy">${esc(t('epic.copyPath'))}</button>
      <button type="button" class="btn sm primary" id="epic-file">${icon('upload')}${esc(t('epic.choose'))}</button></div>
    <span class="small muted">${esc(HEROIC_DIR)}</span>
    ${status}
    <span class="small"><b>${esc(t('epic.dates'))}</b></span>
    <p class="small">${esc(t('epic.dates.how'))}</p>
    <div class="row"><button type="button" class="btn sm" id="epic-copy-meta">${esc(t('epic.copyPath'))}</button></div>
    <span class="small muted">${esc(EPIC_META_DIR)}</span>
    <p class="small muted">${esc(t('epic.hint'))}</p>`;
  box.querySelector('#epic-copy').onclick = () => {
    if (navigator.clipboard) navigator.clipboard.writeText(HEROIC_DIR).then(() => toast(t('epic.copied')), () => toast(HEROIC_DIR));
    else toast(HEROIC_DIR);
  };
  box.querySelector('#epic-copy-meta').onclick = () => {
    if (navigator.clipboard) navigator.clipboard.writeText(EPIC_META_DIR).then(() => toast(t('epic.copied')), () => toast(EPIC_META_DIR));
    else toast(EPIC_META_DIR);
  };
  box.querySelector('#epic-file').onclick = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'application/json,.json';
    input.onchange = async () => {
      const files = [...input.files];
      if (!files.length) return;
      const texts = await Promise.all(files.map(f => f.text().catch(() => '')));
      const { games } = parseEpicFiles(texts);
      if (!games.length) { epicResult = { bad: true }; renderEpicBox(); toast(t('epic.bad')); return; }
      const plan = planEpicImport(store.all(), games);
      // Like Steam data: does not bump `updated`, so the person's edits on
      // any device win over a fresh import.
      store.applySteam(plan);
      for (const id of plan.remove) store.remove(id);
      epicResult = { added: plan.add.length, dupes: plan.dupes, known: plan.known, at: Date.now() };
      // Shown on the "Epic" switch above the list.
      store.setSetting('epicLastImport', epicResult.at);
      renderEpicBox();
      toast(t('epic.added', { n: plan.add.length }));
      epicSteamSync();
    };
    input.click();
  };
}

function renderOffersBox() {
  const box = top.querySelector('#offers-box');
  if (!box) return;
  const ign = ignoredList(store.settings.ignored);
  const n = Object.keys(store.ruIndex()?.apps || {}).length;
  box.innerHTML = `<b>${esc(t('offers.title'))}</b>
    <label class="check"><input type="checkbox" id="hide-ru"${store.settings.hideRu ? ' checked' : ''}> ${esc(t('offers.hideRu'))}</label>
    <p class="small muted">${esc(t('offers.ruHint', { names: RU_CURATORS.map(c => c.name).join(', ') }))}${n ? ` ${esc(t('offers.ruCount', { n }))}.` : ''}</p>
    <details class="ign-dd"><summary class="small">${esc(t('offers.ignored', { n: ign.length }))}</summary>
      ${ign.length ? `<ul class="ign-list">${ign.map(g => `<li><span>${esc(g.title || 'App ' + g.appId)}</span><button type="button" class="linkbtn" data-unign="${g.appId}">${esc(t('offers.unignore'))}</button></li>`).join('')}</ul>`
        : `<p class="small muted">${esc(t('offers.ignoredEmpty'))}</p>`}
    </details>`;
  box.querySelector('#hide-ru').onchange = e => { store.setSetting('hideRu', e.target.checked); renderPage(); };
  box.querySelectorAll('[data-unign]').forEach(b => {
    b.onclick = () => {
      const g = ign.find(x => x.appId === Number(b.dataset.unign));
      store.setIgnored(g.appId, g.title, false);
      renderOffersBox();
      box.querySelector('.ign-dd').open = true;
    };
  });
}
store.onChange(() => { if (!top.querySelector('.menu-dd')?.open) renderOffersBox(); });

onSyncState(st => {
  renderSteamBox();
  // The welcome card on an empty library shows the import progress.
  if (!store.list().length && route() === 'library') renderPage();
  renderFamilyBox();
  renderEpicBox();
  // Only new games are worth a message; hour updates happen every sync.
  if (!st.busy && !st.error && st.result?.added) {
    toast(t('steam.result', st.result));
  }
});

function exportBackup() {
  const data = JSON.stringify({ ...makeBackup(store.all(), Date.now(), store.settings.collections), ignored: store.settings.ignored }, null, 1);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  a.download = `optigames-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  top.querySelector('.menu-dd').open = false;
}

function importBackup() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'application/json,.json';
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    let list = null;
    let raw = null;
    try { raw = JSON.parse(await file.text()); list = readBackup(raw); } catch { list = null; }
    if (!list) { toast(t('menu.import.bad')); return; }
    // Collections from the file are added to the ones here (same id = skip).
    if (Array.isArray(raw.collections)) {
      const have = new Set(store.settings.collections.map(c => c.id));
      store.setCollections([...store.settings.collections, ...raw.collections.filter(c => !have.has(c?.id))]);
    }
    store.mergeIgnored(raw.ignored);
    toast(t('menu.imported', { n: store.importMany(list) }));
  };
  input.click();
  top.querySelector('.menu-dd').open = false;
}

function renderAll() {
  renderTop();
  renderTabs();
  renderPage();
}

// Nobody signed in (or the account's PIN not entered yet): only the sign-in
// screen, no syncing. Signing in reloads the page.
function renderGate() {
  document.documentElement.lang = getLang();
  document.title = t('brand');
  document.querySelector('.skip').textContent = t('skip');
  top.innerHTML = `
    <span class="logo">${icon('game', 'logo-mark')}<b>${esc(t('brand.short'))}</b><span class="muted small logo-sub">Auto Vault</span></span>
    <span class="grow"></span>
    <label class="field lang">${icon('globe')}<select id="lang" aria-label="${esc(t('language'))}">
      ${LANGS.map(([code, name]) => `<option value="${code}"${code === getLang() ? ' selected' : ''}>${esc(name)}</option>`).join('')}
    </select></label>`;
  top.querySelector('#lang').onchange = e => { setLang(e.target.value); store.settings.lang = e.target.value; renderGate(); };
  renderAuth(app, location.hash === '#signup' ? 'register' : null);
}

if (needsSignIn(store.profiles(), store.unlockedId()) || store.freshDevice() || location.hash === '#signup') {
  document.body.classList.add('gated');
  renderGate();
} else {
  startSelects();
  store.onChange(renderPage);
  // A link with a library view (#?status=…) opens the list with it.
  window.addEventListener('hashchange', () => { applyViewFromAddress(); renderAll(); scrollTo(0, 0); });
  applyViewFromAddress();
  renderAll();
  startAutoSync();
  startDriveSync();
}

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => { /* offline mode is a bonus */ });
}
