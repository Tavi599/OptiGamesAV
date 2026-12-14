// Picking games by tapping their covers, with a search field: used to fill a
// hand-made collection and the "Priority" queue. Draws; the caller saves.
import { t, getLang } from './i18n.js';
import { esc } from './logic.js';
import { icon } from './ui.js';
import { visibleGames } from './filters.js';
import { SHELVES } from './schema.js';
import { card } from './views.js';

const SHOW_MAX = 240; // covers drawn at once; the search narrows the rest
let q = '';
let typing = false;
let lastTapped = ''; // the cover keeps the keyboard focus after the redraw

export function resetPicker() { q = ''; typing = false; lastTapped = ''; }

function gridHtml(all, isOn) {
  const games = visibleGames(all, { q, shelves: SHELVES, sort: 'title', dir: 1 });
  if (!games.length) return `<div class="empty"><p>${esc(t('lib.nothing'))}</p></div>`;
  return `<ol class="grid pickgrid">${games.slice(0, SHOW_MAX).map(e => `<li class="pick${isOn(e) ? ' on' : ''}">
      ${card(e)}<span class="pcheck" aria-hidden="true">${icon(isOn(e) ? 'check' : 'plus')}</span></li>`).join('')}</ol>
    ${games.length > SHOW_MAX ? `<p class="muted small">${esc(t('picker.more', { n: (games.length - SHOW_MAX).toLocaleString(getLang() === 'uk' ? 'uk-UA' : 'en-GB') }))}</p>` : ''}`;
}

// The search row and the covers. `n` = how many are chosen.
export function pickerHtml(all, isOn, n, extra = '') {
  return `<section class="toolbar pickbar">
    <label class="field search">${icon('search')}<input id="pick-q" type="search" value="${esc(q)}" placeholder="${esc(t('search'))}" aria-label="${esc(t('search'))}" aria-keyshortcuts="/"></label>
    ${extra}
    <span class="pickn" aria-live="polite">${esc(t('picker.chosen', { n }))}</span>
    <button type="button" class="btn primary" id="pick-done">${icon('check')}${esc(t('picker.done'))}</button>
  </section>
  <p class="muted small pickhint">${esc(t('picker.hint'))}</p>
  <div id="pick-grid">${gridHtml(all, isOn)}</div>`;
}

// toggle(id) saves; the store change redraws the page, so the search keeps
// its text and focus here.
export function bindPicker(root, { all, isOn, toggle, done }) {
  const input = root.querySelector('#pick-q');
  const bindGrid = () => {
    root.querySelectorAll('#pick-grid [data-open]').forEach(b => {
      const e = all.find(x => x.id === b.dataset.open);
      b.setAttribute('aria-pressed', String(Boolean(e && isOn(e))));
      b.onclick = () => { lastTapped = b.dataset.open; typing = false; toggle(b.dataset.open); };
    });
  };
  bindGrid();
  if (typing) { input.focus(); input.setSelectionRange(q.length, q.length); }
  else if (lastTapped) root.querySelector(`#pick-grid [data-open="${CSS.escape(lastTapped)}"]`)?.focus({ preventScroll: true });
  input.oninput = () => {
    q = input.value;
    root.querySelector('#pick-grid').innerHTML = gridHtml(all, isOn);
    bindGrid();
  };
  input.onfocus = () => { typing = true; };
  input.onblur = () => { typing = false; };
  root.querySelector('#pick-done').onclick = () => { resetPicker(); done(); };
}
