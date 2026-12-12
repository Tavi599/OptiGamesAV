// Deals screen (#deals): Steam sales in the Ukrainian store for games the
// person wants, with how today's discount compares to the last 6 months and 2 years.
import { t, getLang, genreName } from './i18n.js';
import { esc, safeUrl, coverUrls, steamStoreUrl } from './logic.js';
import { dealRow, sortDeals, filterDeals, dealGenres, fmtUah, DEAL_SORTS, DEAL_SHOW, DEAL_FROM, DEAL_CUTS, DEAL_REVIEWS, DEAL_UA } from './deals.js';
import { candidates, refreshDeals, moreDeals, dealsState, onDeals, SALE_MAX_PAGES } from './dealsync.js';
import { icon, coverImg, toast } from './ui.js';
import { store } from './store.js';
import { openGame } from './panel.js';
import { reviewTone } from './views.js';

// Filters live for the session only.
const ui = { show: 'all', from: 'all', sort: 'record', minCut: 0, genre: '', minReview: 0, ua: '' };
let mountedRoot = null;
let started = false;

const date = ms => new Date(ms).toLocaleDateString(getLang() === 'uk' ? 'uk-UA' : 'en-GB', { day: 'numeric', month: 'short' });
const monthY = ms => new Date(ms).toLocaleDateString(getLang() === 'uk' ? 'uk-UA' : 'en-GB', { month: 'short', year: 'numeric' });
const uah = k => fmtUah(k, getLang());

function rows() {
  const cache = store.dealsCache();
  return candidates()
    .map(c => dealRow(c, cache.prices[c.appId]?.p, cache.lows[c.appId]?.l))
    .filter(Boolean);
}

// "Best price in 2 years" when today is the record, otherwise the best past sale
// per window (the 6-month line is left out when it is the same sale).
function recordLines(r) {
  const lines = [];
  if (r.record) lines.push(`<li class="rec on">${icon('star')}${esc(t('deals.record', { window: t('deals.window.' + r.record) }))}</li>`);
  const same = r.m6 && r.y2 && r.m6.cut === r.y2.cut && r.m6.at === r.y2.at;
  for (const k of ['m6', 'y2']) {
    const w = r[k];
    if (!w || r.record === 'y2' || r.record === k || (k === 'm6' && same)) continue;
    lines.push(`<li class="rec">${esc(t('deals.best', { window: t('deals.window.' + k), cut: w.cut, price: uah(w.price), date: monthY(w.at) }))}</li>`);
  }
  return lines.join('');
}

// "Very Positive · 92% of 12 345 reviews", coloured like Steam's.
function reviewLine(r) {
  if (!r.reviewCount) return '';
  const label = r.reviewScore ? t('review.' + r.reviewScore) : '';
  const count = r.reviewCount.toLocaleString(getLang() === 'uk' ? 'uk-UA' : 'en-GB');
  return `<div class="small deal-review rv-${reviewTone(r.reviewPercent)}">${esc(t('deals.reviews', { label, percent: r.reviewPercent, count }).replace(': · ', ': '))}</div>`;
}

function tile(r) {
  const entry = r.entryId ? store.get(r.entryId) : null;
  const covers = entry ? coverUrls(entry) : coverUrls({ steamAppId: r.appId, steam: { cover: r.cover, header: r.header } });
  const itad = safeUrl(`https://isthereanydeal.com/search/?q=${encodeURIComponent(r.title)}`);
  return `<div class="tile deal${r.record ? ' rec-' + r.record : ''}">
    <a class="deal-link" href="${esc(safeUrl(steamStoreUrl(r.appId)))}" target="_blank" rel="noopener noreferrer" title="${esc(t('deals.openSteam'))}">
      <div class="cover">${coverImg(covers, r.title)}
        <span class="cut">−${r.pct}%</span>
        ${r.reviewPercent ? `<span class="review rv-${reviewTone(r.reviewPercent)}">${r.reviewPercent}%</span>` : ''}
        ${r.record || r.uaOfficial ? `<span class="badges">${r.record ? `<span class="badge rec-badge">${esc(t('deals.recordShort.' + r.record))}</span>` : ''}${r.uaOfficial ? `<span class="badge mark-uaOfficial" title="${esc(t(r.uaAudio ? 'card.uaAudio' : 'mark.uaOfficial'))}">UA</span>` : ''}</span>` : ''}
      </div>
      <span class="tile-name"><span>${esc(r.title)}</span></span>
    </a>
    <div class="deal-price"><b>${esc(uah(r.final))}</b> <s class="muted">${esc(uah(r.original))}</s></div>
    ${reviewLine(r)}
    ${r.ends ? `<div class="small muted">${esc(t('deals.ends', { date: date(r.ends) }))}</div>` : ''}
    ${r.rec && r.because?.length ? `<div class="small muted">${esc(t('recs.because', { games: r.because.join(', ') }))}</div>` : ''}
    ${r.lowsKnown ? `<ul class="recs small">${recordLines(r)}</ul>` : ''}
    <div class="deal-acts small">
      ${r.wishlist ? `<span class="muted">${esc(t('deals.from.wishlist'))}</span>` : r.rec ? `<span class="muted">${esc(t('deals.recommended'))}</span>` : ''}
      ${entry ? `<button type="button" class="linkbtn" data-open="${esc(entry.id)}">${esc(t('deals.card'))}</button>` : ''}
      ${itad ? `<a href="${esc(itad)}" target="_blank" rel="noopener noreferrer">${esc(t('deals.history'))}</a>` : ''}
      <button type="button" class="linkbtn" data-ignore="${r.appId}" data-title="${esc(r.title)}">${esc(t('deals.ignore'))}</button>
    </div>
  </div>`;
}

function status(all) {
  if (dealsState.error === 'no_proxy') return t('deals.noProxy');
  const parts = [];
  if (dealsState.busy) parts.push(t('deals.loading'));
  else if (dealsState.error) parts.push(t(dealsState.error === 'timeout' ? 'deals.timeout' : 'deals.error'));
  else if (dealsState.at) parts.push(t('deals.updated', { time: new Date(dealsState.at).toLocaleTimeString(getLang() === 'uk' ? 'uk-UA' : 'en-GB', { hour: '2-digit', minute: '2-digit' }) }));
  if (dealsState.lows) parts.push(t('deals.lowsProgress', { done: dealsState.lows.done, total: dealsState.lows.total }));
  if (dealsState.itad === 'no_key') parts.push(t('deals.noItad'));
  else if (dealsState.itad === 'bad_key') parts.push(t('deals.badItad'));
  else if (dealsState.itad === 'rate') parts.push(t('deals.itadRate'));
  else if (dealsState.itad === 'error') parts.push(t('deals.itadDown'));
  if (!store.settings.steamId) parts.push(t('deals.noWishlist'));
  else if (!store.dealsCache().wishlist?.games?.length && !dealsState.busy) parts.push(t('deals.emptyWishlist'));
  if (all.watched) parts.push(t('deals.watched', { n: all.watched }));
  return parts.join(' · ');
}

function moreBtn() {
  const sale = store.dealsCache().sale;
  if (!sale) return '';
  if (sale.end || sale.pages >= SALE_MAX_PAGES) return `<p class="muted small deal-more">${esc(t('deals.noMore'))}</p>`;
  return `<div class="deal-more"><button type="button" class="btn" id="deal-more" ${dealsState.busy ? 'disabled' : ''}>${esc(t(dealsState.busy ? 'deals.searching' : 'deals.more'))}</button></div>`;
}

export function renderDeals(root) {
  mountedRoot = root;
  if (!started) {
    started = true;
    onDeals(() => { if (mountedRoot?.isConnected && location.hash.startsWith('#deals')) renderDeals(mountedRoot); });
    refreshDeals();
  } else if (!dealsState.busy && Date.now() - dealsState.at > 10 * 60 * 1000) {
    refreshDeals();
  }
  const watched = candidates().length;
  const every = rows();
  const genres = dealGenres(every);
  if (ui.genre && !genres.some(g => g.genre === ui.genre)) ui.genre = '';
  const list = sortDeals(filterDeals(every, ui), ui.sort);
  const seg = (key, values, label) => `<div class="seg" role="group" aria-label="${esc(t(label))}">${values.map(v =>
    `<button type="button" data-${key}="${v}" class="${ui[key] === v ? 'on' : ''}" aria-pressed="${ui[key] === v}">${esc(t(`deals.${key}.${v}`))}</button>`).join('')}</div>`;
  root.innerHTML = `
  <section class="page-head">
    <h1>${esc(t('nav.deals'))} <small class="muted">${list.length === every.length ? every.length : `${list.length} / ${every.length}`}</small></h1>
    <p class="muted small">${esc(t('deals.hint'))}</p>
  </section>
  <div class="deal-bar">
    ${seg('show', DEAL_SHOW, 'deals.show')}
    ${seg('from', DEAL_FROM, 'deals.fromLabel')}
    <label class="field">${icon('sort')}<select id="deal-sort" aria-label="${esc(t('deals.sortLabel'))}">
      ${DEAL_SORTS.map(s => `<option value="${s}"${s === ui.sort ? ' selected' : ''}>${esc(t('deals.sort.' + s))}</option>`).join('')}
    </select></label>
    <label class="field">${icon('filter')}<select id="deal-cut" aria-label="${esc(t('deals.cutLabel'))}">
      ${DEAL_CUTS.map(c => `<option value="${c}"${c === ui.minCut ? ' selected' : ''}>${esc(c ? t('deals.cutFrom', { n: c }) : t('deals.cutAny'))}</option>`).join('')}
    </select></label>
    <label class="field"><select id="deal-review" aria-label="${esc(t('deals.reviewLabel'))}">
      ${DEAL_REVIEWS.map(v => `<option value="${v}"${v === ui.minReview ? ' selected' : ''}>${esc(v ? t('deals.reviewFrom', { n: v }) : t('deals.reviewAny'))}</option>`).join('')}
    </select></label>
    <label class="field"><select id="deal-ua" aria-label="${esc(t('deals.uaLabel'))}">
      ${DEAL_UA.map(v => `<option value="${v}"${v === ui.ua ? ' selected' : ''}>${esc(t('deals.ua.' + (v || 'any')))}</option>`).join('')}
    </select></label>
    <label class="field"><select id="deal-genre" aria-label="${esc(t('deals.genreLabel'))}">
      <option value="">${esc(t('deals.genreAny'))}</option>
      ${genres.map(g => `<option value="${esc(g.genre)}"${g.genre === ui.genre ? ' selected' : ''}>${esc(genreName(g.genre))} (${g.count})</option>`).join('')}
    </select></label>
    <button type="button" class="btn sm ghost" id="deal-refresh" ${dealsState.busy ? 'disabled' : ''}>${esc(t('deals.refresh'))}</button>
  </div>
  <p class="muted small deal-status" aria-live="polite">${esc(status({ watched }))}</p>
  ${list.length ? `<div class="grid deals">${list.map(tile).join('')}</div>`
    : `<div class="empty"><p>${esc(t(dealsState.busy ? 'deals.loading' : every.length ? 'deals.noneFiltered' : 'deals.none'))}</p></div>`}
  ${moreBtn()}`;

  root.querySelectorAll('[data-show]').forEach(b => { b.onclick = () => { ui.show = b.dataset.show; renderDeals(root); }; });
  root.querySelectorAll('[data-from]').forEach(b => { b.onclick = () => { ui.from = b.dataset.from; renderDeals(root); }; });
  root.querySelector('#deal-sort').onchange = e => { ui.sort = e.target.value; renderDeals(root); };
  root.querySelector('#deal-cut').onchange = e => { ui.minCut = Number(e.target.value) || 0; renderDeals(root); };
  root.querySelector('#deal-review').onchange = e => { ui.minReview = Number(e.target.value) || 0; renderDeals(root); };
  root.querySelector('#deal-ua').onchange = e => { ui.ua = e.target.value; renderDeals(root); };
  root.querySelector('#deal-genre').onchange = e => { ui.genre = e.target.value; renderDeals(root); };
  const more = root.querySelector('#deal-more');
  if (more) more.onclick = () => moreDeals().then(n => { if (n === 0) toast(t('deals.noMore')); });
  root.querySelector('#deal-refresh').onclick = () => refreshDeals({ force: true });
  root.querySelectorAll('[data-open]').forEach(b => { b.onclick = () => openGame(b.dataset.open); });
  root.querySelectorAll('[data-ignore]').forEach(b => {
    b.onclick = () => {
      const id = Number(b.dataset.ignore);
      store.setIgnored(id, b.dataset.title, true);
      toast(t('deals.ignored'), { action: t('undo'), onAction: () => store.setIgnored(id, b.dataset.title, false) });
      renderDeals(root);
    };
  });
}
