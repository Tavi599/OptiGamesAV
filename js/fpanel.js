// Shared pieces of the filter look: chips, the filter panel (side panel on
// computers, sheet from below on phones), the row of active filters and the
// "Filters (N)" button. Used by the library, Recommendations and Deals.
import { t } from './i18n.js';
import { esc } from './logic.js';
import { icon } from './ui.js';

export const chip = (on, attrs, label, count, cls = '') =>
  `<button type="button" class="chip${on ? ' on' : ''}${!on && count === 0 ? ' zero' : ''}${cls ? ' ' + cls : ''}" ${attrs} aria-pressed="${on}">${esc(label)}${count !== undefined ? ` <small>${count}</small>` : ''}</button>`;

export const frow = (label, body) => body ? `<div class="frow"><span class="frow-label">${esc(label)}</span><div class="chips">${body}</div></div>` : '';

export const fgroup = (n, title, body) => `<section class="fgroup"><h3><span>${n}</span> · ${esc(title)}</h3>${body}</section>`;

// The "Filters" button; n = number of active filters.
export const filterButton = (open, n, title = t('lib.filters.title')) =>
  `<button type="button" class="btn ftoggle${open || n ? ' on' : ''}" id="filt" aria-expanded="${open}" aria-controls="fpanel">${icon('filter')}<span>${esc(title)}</span>${n ? ` <small>${n}</small>` : ''}</button>`;

// Active filters as removable chips; each item is { label }.
export const activeRow = items => items.length ? `<div class="activef" role="group" aria-label="${esc(t('lib.filters.active'))}">
    ${items.map((f, i) => `<button type="button" class="achip" data-unset="${i}" aria-label="${esc(t('lib.filters.remove', { name: f.label }))}">${esc(f.label)}<i aria-hidden="true">${icon('close')}</i></button>`).join('')}
    <button type="button" class="linkbtn" id="reset">${esc(t('lib.filters.resetAll'))}</button>
  </div>` : '';

// The panel itself. body = groups; canReset shows "Reset all" in its head.
export const filterPanel = ({ body, shown, canReset }) => `<div class="fscrim" data-fclose></div>
  <aside class="fpanel" id="fpanel" role="dialog" aria-modal="false" aria-labelledby="fpanel-h">
    <div class="fhead"><h2 id="fpanel-h" tabindex="-1">${esc(t('lib.filters.title'))}</h2>
      ${canReset ? `<button type="button" class="linkbtn" data-freset>${esc(t('lib.filters.resetAll'))}</button>` : ''}
      <button type="button" class="rb ghost" data-fclose aria-label="${esc(t('lib.filters.close'))}" title="${esc(t('lib.filters.close'))}">${icon('close')}</button></div>
    <div class="fbody">${body}</div>
    <div class="ffoot"><button type="button" class="btn primary" data-fclose>${esc(t('lib.filters.show', { n: shown }))}</button></div>
  </aside>`;

// Wires a page's panel: open/close, reset and removal of active chips.
// The panel's scroll position survives redraws.
export function bindFilters(root, { open, setOpen, items, reset, redraw }) {
  const q = s => root.querySelector(s);
  if (q('#filt')) q('#filt').onclick = () => { setOpen(!open); redraw(); if (!open) q('#fpanel-h')?.focus(); };
  root.querySelectorAll('[data-fclose]').forEach(b => { b.onclick = () => { setOpen(false); redraw(); q('#filt')?.focus(); }; });
  root.querySelectorAll('[data-freset]').forEach(b => { b.onclick = () => { reset(); redraw(); }; });
  if (q('#reset')) q('#reset').onclick = () => { reset(); redraw(); };
  root.querySelectorAll('[data-unset]').forEach(b => { b.onclick = () => { items[Number(b.dataset.unset)]?.unset(); redraw(); }; });
}

// Keeps the panel's scroll across a redraw: call before innerHTML, then the returned function after.
export function keepPanelScroll(root) {
  const top = root.querySelector('.fbody')?.scrollTop || 0;
  return () => { const fb = root.querySelector('.fbody'); if (fb) fb.scrollTop = top; };
}

// Esc closes the panel of whichever page is shown; F toggles it.
const pages = new Map();
export function registerPanelKeys(hashPrefix, { isOpen, setOpen, redraw }) {
  pages.set(hashPrefix, { isOpen, setOpen, redraw });
  if (pages.size > 1) return;
  document.addEventListener('keydown', e => {
    const p = pages.get((location.hash.match(/^#[a-z]+/) || [''])[0]);
    if (!p || document.querySelector('#layer .panel') || e.ctrlKey || e.metaKey || e.altKey) return;
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable;
    if (e.key === 'Escape' && p.isOpen()) { p.setOpen(false); p.redraw(); document.getElementById('filt')?.focus(); }
    else if (!typing && e.code === 'KeyF' && document.getElementById('filt')) { e.preventDefault(); p.setOpen(!p.isOpen()); p.redraw(); }
  });
}
