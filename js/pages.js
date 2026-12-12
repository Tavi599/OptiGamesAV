// "Play next" (the priority queue) and "Collections" screens.
import { t, genreName } from './i18n.js';
import { esc, fmtHours, coverUrls } from './logic.js';
import { visibleGames } from './filters.js';
import { priorityList, priorityPatches, collectionView } from './lists.js';
import { icon, coverImg, toast } from './ui.js';
import { store } from './store.js';
import { openGame } from './panel.js';

export function renderPriority(root) {
  const list = priorityList(store.list());
  root.innerHTML = `
  <section class="page-head">
    <h1>${esc(t('prio.title'))} <small class="muted">${list.length}</small></h1>
    <p class="muted small">${esc(t('prio.hint'))}</p>
  </section>
  ${list.length ? `<ol class="queue">${list.map((e, i) => {
    const hours = fmtHours(e.playtimeMinutes);
    return `<li class="qrow">
      <span class="qnum">${i + 1}</span>
      <button type="button" class="qopen" data-open="${esc(e.id)}">
        <span class="qcover">${coverImg(coverUrls(e), e.title)}</span>
        <span class="qtext"><b>${esc(e.title)}</b>
          <span class="small muted"><i class="dot st-${e.status}"></i>${esc(t('status.' + e.status))}${hours ? ` · ${esc(hours)} ${esc(t('h'))}` : ''}${e.genres.length ? ` · ${esc(e.genres.slice(0, 3).map(genreName).join(', '))}` : ''}</span>
        </span>
      </button>
      <span class="qbtns">
        <button type="button" class="rb sm" data-act="top" data-id="${esc(e.id)}" title="${esc(t('prio.top'))}" aria-label="${esc(t('prio.top'))}" ${i === 0 ? 'disabled' : ''}>⤒</button>
        <button type="button" class="rb sm" data-act="up" data-id="${esc(e.id)}" title="${esc(t('prio.up'))}" aria-label="${esc(t('prio.up'))}" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button type="button" class="rb sm" data-act="down" data-id="${esc(e.id)}" title="${esc(t('prio.down'))}" aria-label="${esc(t('prio.down'))}" ${i === list.length - 1 ? 'disabled' : ''}>↓</button>
        <button type="button" class="rb sm" data-act="remove" data-id="${esc(e.id)}" title="${esc(t('prio.remove'))}" aria-label="${esc(t('prio.remove'))}">${icon('close')}</button>
      </span>
    </li>`;
  }).join('')}</ol>`
    : `<div class="empty"><p>${esc(t('prio.empty'))}</p></div>`}`;

  root.querySelectorAll('[data-open]').forEach(b => { b.onclick = () => openGame(b.dataset.open); });
  root.querySelectorAll('[data-act]').forEach(b => {
    b.onclick = () => store.saveMany(priorityPatches(store.list(), b.dataset.id, b.dataset.act));
  });
}

export function renderCollections(root) {
  const all = store.list();
  const cols = store.settings.collections;
  root.innerHTML = `
  <section class="page-head">
    <h1>${esc(t('col.title'))} <small class="muted">${cols.length}</small></h1>
    <p class="muted small">${esc(t('col.hint'))}</p>
  </section>
  ${cols.length ? `<div class="colgrid">${cols.map(c => {
    const games = visibleGames(all, c.view);
    const covers = games.slice(0, 4).map(e => `<span>${coverImg(coverUrls(e), e.title)}</span>`).join('');
    return `<div class="colcard">
      <button type="button" class="colopen" data-col="${esc(c.id)}">
        <span class="colcovers">${covers}</span>
        <b>${esc(c.name)}</b>
        <span class="small muted">${esc(t('lib.count', { n: games.length }))} · ${esc(describe(c.view))}</span>
      </button>
      <button type="button" class="rb sm coldel" data-del="${esc(c.id)}" title="${esc(t('col.delete'))}" aria-label="${esc(t('col.delete'))}">${icon('trash')}</button>
    </div>`;
  }).join('')}</div>`
    : `<div class="empty"><p>${esc(t('col.empty'))}</p><a class="btn primary" href="#">${esc(t('nav.library'))}</a></div>`}`;

  root.querySelectorAll('[data-col]').forEach(b => {
    b.onclick = () => {
      const c = store.settings.collections.find(x => x.id === b.dataset.col);
      if (!c) return;
      store.setView(collectionView(c.view));
      location.hash = '';
    };
  });
  root.querySelectorAll('[data-del]').forEach(b => {
    b.onclick = () => {
      const before = store.settings.collections;
      const c = before.find(x => x.id === b.dataset.del);
      if (!c) return;
      store.setCollections(before.filter(x => x.id !== c.id));
      toast(t('col.deleted', { name: c.name }), { action: t('undo'), onAction: () => store.setCollections(before) });
    };
  });
}

// Short human description of a collection's filters.
function describe(v) {
  const parts = [];
  if (v.favorite) parts.push(t('favorite'));
  if (v.status !== 'all') parts.push(t('status.' + v.status));
  parts.push(...v.genres.map(genreName));
  parts.push(...v.marks.map(m => t('mark.' + m)));
  if (v.source !== 'all') parts.push(t('source.' + v.source));
  if (v.q) parts.push(`“${v.q}”`);
  return parts.length ? parts.join(', ') : t('col.all');
}
