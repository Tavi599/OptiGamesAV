// App shell: header, navigation, language switch, backup menu, redraws.
import { t, setLang, getLang, LANGS } from './i18n.js';
import { esc, makeBackup, readBackup } from './logic.js';
import { icon, toast } from './ui.js';
import { store } from './store.js';
import { renderLibrary } from './views.js';

setLang(store.settings.lang);

const top = document.getElementById('top');
const app = document.getElementById('app');

function renderTop() {
  document.documentElement.lang = getLang();
  document.title = t('brand');
  document.querySelector('.skip').textContent = t('skip');
  top.innerHTML = `
    <a class="logo" href="./">${icon('game', 'logo-mark')}<b>${esc(t('brand.short'))}</b><span class="muted small logo-sub">Auto Vault</span></a>
    <nav class="nav" aria-label="${esc(t('nav.library'))}">
      <a href="./" class="on" aria-current="page">${esc(t('nav.library'))}</a>
      <span class="soon" title="${esc(t('nav.soon'))}">${esc(t('nav.recommendations'))}</span>
      <span class="soon" title="${esc(t('nav.soon'))}">${esc(t('nav.deals'))}</span>
    </nav>
    <span class="grow"></span>
    <label class="field lang">${icon('globe')}<select id="lang" aria-label="${esc(t('language'))}">
      ${LANGS.map(([code, name]) => `<option value="${code}"${code === getLang() ? ' selected' : ''}>${esc(name)}</option>`).join('')}
    </select></label>
    <details class="dd menu-dd"><summary class="rb" aria-label="${esc(t('menu'))}">${icon('menu')}</summary>
      <div class="pop menu">
        <button type="button" id="export">${icon('download')}${esc(t('menu.export'))}</button>
        <button type="button" id="import">${icon('upload')}${esc(t('menu.import'))}</button>
      </div>
    </details>`;
  top.querySelector('#lang').onchange = e => {
    store.setSetting('lang', e.target.value);
    setLang(e.target.value);
    renderAll();
  };
  top.querySelector('#export').onclick = exportBackup;
  top.querySelector('#import').onclick = importBackup;
}

function exportBackup() {
  const data = JSON.stringify(makeBackup(store.all()), null, 1);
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
    try { list = readBackup(JSON.parse(await file.text())); } catch { list = null; }
    if (!list) { toast(t('menu.import.bad')); return; }
    toast(t('menu.imported', { n: store.importMany(list) }));
  };
  input.click();
  top.querySelector('.menu-dd').open = false;
}

function renderAll() {
  renderTop();
  renderLibrary(app);
}

store.onChange(() => renderLibrary(app));
renderAll();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => { /* offline mode is a bonus */ });
}
