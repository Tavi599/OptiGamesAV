// "Ignore" screen (#ignored): games hidden from recommendations and deals,
// newest first, with search; "Return" takes a game off the list (undo in the toast).
import { t, getLang } from './i18n.js';
import { esc, coverUrls, steamStoreUrl, safeUrl } from './logic.js';
import { icon, coverImg, toast } from './ui.js';
import { store } from './store.js';
import { openGame } from './panel.js';
import { ignoredList, filterIgnored } from './ru.js';

// A link to this screen for Recommendations and Deals (the phone tab bar has no room for it).
export const ignoredLink = () => {
  const n = ignoredList(store.settings.ignored).length;
  return n ? ` <a href="#ignored">${esc(t('offers.ignored', { n }))}</a>` : '';
};

const STEAM_CDN = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps';
let query = '';

const day = ms => (ms ? new Date(ms).toLocaleDateString(getLang() === 'uk' ? 'uk-UA' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

function tile(g) {
  const entry = store.get(`steam:${g.appId}`);
  const name = g.title || entry?.title || `App ${g.appId}`;
  const covers = entry ? coverUrls(entry) : [`${STEAM_CDN}/${g.appId}/library_600x900.jpg`, `${STEAM_CDN}/${g.appId}/header.jpg`];
  return `<div class="tile rec ign-tile">
    <a class="cover" href="${esc(safeUrl(steamStoreUrl(g.appId)))}" target="_blank" rel="noopener noreferrer" title="${esc(t('ignored.steam'))}">${coverImg(covers, name)}</a>
    <span class="tile-name"><span>${esc(name)}</span></span>
    <span class="small muted">${esc([g.at ? t('ignored.since', { date: day(g.at) }) : '', entry ? t('ignored.inLibrary') : ''].filter(Boolean).join(' · '))}</span>
    <span class="rec-btns">
      <button type="button" class="btn sm" data-unign="${g.appId}" aria-label="${esc(t('ignored.return') + ': ' + name)}">${icon('back')}${esc(t('ignored.return'))}</button>
      ${entry ? `<button type="button" class="btn sm ghost" data-open="${esc(entry.id)}">${esc(t('ignored.open'))}</button>` : ''}
    </span>
  </div>`;
}

export function renderIgnored(root) {
  const all = ignoredList(store.settings.ignored);
  const list = filterIgnored(all, query);
  root.innerHTML = `
  <section class="page-head">
    <h1>${esc(t('ignored.title'))} <small class="muted">${all.length}</small></h1>
    <p class="muted small">${esc(t('ignored.hint'))}</p>
  </section>
  ${all.length ? `<section class="toolbar">
    <label class="field search">${icon('search')}<input id="ign-q" type="search" value="${esc(query)}" placeholder="${esc(t('ignored.search'))}" aria-label="${esc(t('ignored.search'))}"></label>
  </section>` : ''}
  <div id="ign-body">${body(all, list)}</div>`;
  const q = root.querySelector('#ign-q');
  if (q) q.oninput = () => { query = q.value; drawBody(root); };
  bind(root);
}

function body(all, list) {
  if (!all.length) return `<div class="empty"><p>${esc(t('offers.ignoredEmpty'))}</p></div>`;
  if (!list.length) return `<div class="empty"><p>${esc(t('ignored.none'))}</p></div>`;
  return `<p class="count">${esc(t('lib.count', { n: list.length }))}</p><div class="grid">${list.map(tile).join('')}</div>`;
}

// Typing in the search redraws only the games, so the field keeps focus.
function drawBody(root) {
  const all = ignoredList(store.settings.ignored);
  root.querySelector('#ign-body').innerHTML = body(all, filterIgnored(all, query));
  bind(root);
}

function bind(root) {
  root.querySelectorAll('[data-open]').forEach(b => { b.onclick = () => openGame(b.dataset.open); });
  root.querySelectorAll('[data-unign]').forEach(b => {
    b.onclick = () => {
      const appId = Number(b.dataset.unign);
      const g = ignoredList(store.settings.ignored).find(x => x.appId === appId);
      if (!g) return;
      store.setIgnored(appId, g.title, false);
      toast(t('ignored.returned', { name: g.title || `App ${appId}` }), { action: t('ignored.undo'), onAction: () => store.setIgnored(appId, g.title, true) });
    };
  });
}
