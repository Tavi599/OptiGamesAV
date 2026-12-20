// Small UI helpers: icons, toast, the side panel layer. Nothing here knows
// about games.
import { t } from './i18n.js';
import { esc } from './logic.js';

const PATHS = {
  plus: 'M12 5v14M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7',
  close: 'M6 6l12 12M18 6L6 18',
  search: 'M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14zM20 20l-4-4',
  sort: 'M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4',
  menu: 'M4 7h16M4 12h16M4 17h16',
  back: 'M15 5l-7 7 7 7',
  forward: 'M9 5l7 7-7 7',
  user: 'M12 4a4 4 0 1 0 0 8a4 4 0 0 0 0-8zM4 21c0-4 4-6 8-6s8 2 8 6',
  bookmark: 'M6 3h12v18l-6-4-6 4z',
  family: 'M9 8a3 3 0 1 0 0-6a3 3 0 0 0 0 6zM17 10a2.5 2.5 0 1 0 0-5a2.5 2.5 0 0 0 0 5zM3 21v-2a5 5 0 0 1 10 0v2M13 21v-1.5a4 4 0 0 1 8 0V21',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
  deck: 'M4 6h16v12H4zM8 10v4M6 12h4M16 11h.01M18 13h.01',
  clock: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  download: 'M12 4v12M6 10l6 6 6-6M4 20h16',
  upload: 'M12 20V8M6 14l6-6 6 6M4 4h16',
  globe: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18',
  filter: 'M4 5h16l-6 8v6l-4-2v-4z',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  hide: 'M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6C3.9 8.4 2 12 2 12s3.5 7 10 7c1.9 0 3.6-.6 5-1.5M9.9 9.9a3 3 0 0 0 4.2 4.2',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6z',
  eyeOff: 'M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6C3.9 8.3 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  queue: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  spark: 'M12 3l2 5.5L19.5 10.5 14 12.5 12 18l-2-5.5L4.5 10.5 10 8.5zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
  tag: 'M3 12V4h8l10 10-8 8zM7.5 8.5h.01',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  game: 'M6 9h12a4 4 0 0 1 0 8c-1.5 0-2.5-1-3.5-2h-5C8.5 16 7.5 17 6 17a4 4 0 0 1 0-8zM8 11v3M6.5 12.5h3M16 12h.01M18 13.5h.01',
};
export const icon = (name, cls = 'ic') =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${PATHS[name] || ''}"/></svg>`;

let toastTimer = 0;
// toast('text') or toast('text', { action: 'Undo', onAction })
export function toast(text, opts = {}) {
  const box = document.getElementById('toast');
  box.innerHTML = `<span>${esc(text)}</span>${opts.action ? `<button class="linkbtn" type="button">${esc(opts.action)}</button>` : ''}`;
  box.classList.add('on');
  const btn = box.querySelector('button');
  if (btn) btn.onclick = () => { box.classList.remove('on'); opts.onAction?.(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('on'), opts.action ? 6000 : 3000);
}

// Side panel (game card). One at a time; Escape and the scrim close it.
let onPanelClose = null;
export function openPanel(html, onClose) {
  const layer = document.getElementById('layer');
  layer.innerHTML = `<div class="scrim" data-close></div><aside class="panel" role="dialog" aria-modal="true">
    <button class="rb ghost panel-x" type="button" data-close aria-label="${esc(t('close'))}">${icon('close')}</button>${html}</aside>`;
  document.documentElement.classList.add('locked');
  onPanelClose = onClose || null;
  layer.querySelectorAll('[data-close]').forEach(el => { el.onclick = closePanel; });
  return layer.querySelector('.panel');
}
export function closePanel() {
  const layer = document.getElementById('layer');
  if (!layer.innerHTML) return;
  const cb = onPanelClose;
  onPanelClose = null;
  layer.innerHTML = '';
  document.documentElement.classList.remove('locked');
  cb?.();
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') closePanel(); });

// <img> with fallbacks: tries each URL in turn, then shows the placeholder.
export function coverImg(urls, alt) {
  const [first, ...rest] = urls;
  if (!first) return `<div class="cover-ph">${icon('game')}<span>${esc(alt)}</span></div>`;
  return `<img src="${esc(first)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-fallback="${esc(rest.join(' '))}" data-alt="${esc(alt)}">`;
}
// One listener for every cover image on the page.
document.addEventListener('error', e => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.hasAttribute('data-fallback')) return;
  const rest = img.dataset.fallback.split(' ').filter(Boolean);
  if (rest.length) { img.dataset.fallback = rest.slice(1).join(' '); img.src = rest[0]; return; }
  const ph = document.createElement('div');
  ph.className = 'cover-ph';
  ph.innerHTML = `${icon('game')}<span>${esc(img.dataset.alt || '')}</span>`;
  img.replaceWith(ph);
}, true);
