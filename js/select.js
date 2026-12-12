// Drop-down lists in the site's own style. The native <select> stays in the
// page (hidden) and keeps its value and "change" events, so the code that
// draws and reads it needs no changes: a button shows the chosen option and
// opens a list of rows. Every <select> that appears on the page is picked up
// by itself. DOM only, nothing here knows about games.
import { esc } from './logic.js';

const CHEVRON = '<svg class="ic csel-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
const CHECK = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';

let open = null; // { select, button, pop }

function close(focusButton = false) {
  if (!open) return;
  const { button, pop } = open;
  pop.remove();
  button.setAttribute('aria-expanded', 'false');
  open = null;
  if (focusButton) button.focus();
}

function label(select) {
  const opt = select.options[select.selectedIndex];
  return opt ? opt.textContent : '';
}

function choose(select, index) {
  if (select.selectedIndex !== index) {
    select.selectedIndex = index;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

function place(button, pop) {
  const r = button.getBoundingClientRect();
  const width = Math.max(r.width, 180);
  const left = Math.min(Math.max(8, r.left), innerWidth - width - 8);
  pop.style.minWidth = `${width}px`;
  pop.style.left = `${left}px`;
  const below = innerHeight - r.bottom - 12;
  const above = r.top - 12;
  // Opens downwards unless there is clearly more room above.
  if (below < 200 && above > below) {
    pop.style.bottom = `${innerHeight - r.top + 6}px`;
    pop.style.maxHeight = `${above}px`;
  } else {
    pop.style.top = `${r.bottom + 6}px`;
    pop.style.maxHeight = `${below}px`;
  }
}

function openList(select, button) {
  close();
  const pop = document.createElement('div');
  pop.className = 'csel-pop';
  pop.setAttribute('role', 'listbox');
  const name = select.getAttribute('aria-label');
  if (name) pop.setAttribute('aria-label', name);
  pop.innerHTML = [...select.options].map((o, i) =>
    `<button type="button" role="option" data-i="${i}" aria-selected="${i === select.selectedIndex}"${o.disabled ? ' disabled' : ''}>
      <span>${esc(o.textContent)}</span>${i === select.selectedIndex ? CHECK : ''}</button>`).join('');
  document.body.append(pop);
  place(button, pop);
  button.setAttribute('aria-expanded', 'true');
  open = { select, button, pop };
  pop.addEventListener('click', e => {
    const b = e.target.closest('[data-i]');
    if (!b) return;
    close(true);
    const i = Number(b.dataset.i);
    // A filter (data-clear): picking the chosen option again turns it off.
    choose(select, 'clear' in select.dataset && i === select.selectedIndex ? 0 : i);
  });
  pop.addEventListener('keydown', e => {
    const items = [...pop.querySelectorAll('[data-i]:not([disabled])')];
    const at = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
      next?.focus();
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      close(true);
    }
  });
  (pop.querySelector('[aria-selected="true"]') || pop.querySelector('[data-i]'))?.focus();
}

function enhance(select) {
  if (select.dataset.csel || select.multiple || select.size > 1) return;
  select.dataset.csel = '1';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'csel-btn' + (select.classList.contains('inp') ? ' inp' : '');
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  const name = select.getAttribute('aria-label');
  if (name) button.setAttribute('aria-label', name);
  // A filter (data-clear) that is on shows a cross that turns it off.
  const sync = () => {
    const clear = 'clear' in select.dataset && select.selectedIndex > 0;
    button.classList.toggle('on', clear);
    button.innerHTML = `<span class="csel-val">${esc(label(select))}</span>`
      + (clear ? `<span class="csel-x" data-clear role="button" aria-label="${esc(select.dataset.clear)}" title="${esc(select.dataset.clear)}">×</span>` : CHEVRON);
    button.disabled = select.disabled;
  };
  sync();
  select.classList.add('csel-native');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  select.after(button);
  select.addEventListener('change', sync);
  button.addEventListener('click', e => {
    e.preventDefault(); // inside a <label>: do not pass the click on to the hidden select
    if (e.target.closest('[data-clear]')) { close(); choose(select, 0); return; }
    if (open?.button === button) close(); else openList(select, button);
  });
  button.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); openList(select, button); }
  });
}

export function startSelects(root = document.body) {
  root.querySelectorAll('select').forEach(enhance);
  new MutationObserver(muts => {
    for (const m of muts) for (const n of m.addedNodes) {
      if (n.nodeType !== 1) continue;
      if (n.tagName === 'SELECT') enhance(n); else n.querySelectorAll?.('select').forEach(enhance);
    }
    // The list belongs to a select that was just redrawn away.
    if (open && !open.button.isConnected) close();
  }).observe(root, { childList: true, subtree: true });
  document.addEventListener('pointerdown', e => {
    if (open && !open.pop.contains(e.target) && !open.button.contains(e.target)) close();
  }, true);
  addEventListener('resize', () => close());
  addEventListener('scroll', e => { if (open && !open.pop.contains(e.target)) close(); }, true);
}
