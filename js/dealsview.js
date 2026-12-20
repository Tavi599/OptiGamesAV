// Deals screen (#deals): Steam sales in the Ukrainian store for games the
// person wants, with how today's discount compares to the last 6 months and 2 years.
import { t, getLang, genreName } from './i18n.js';
import { esc, safeUrl, coverUrls, steamStoreUrl } from './logic.js';
import { ignoredLink } from './ignoredview.js';
import { dealRow, sortDeals, filterDeals, dealGenres, fmtUah, DEAL_SORTS, DEAL_SHOW, DEAL_FROM, DEAL_CUTS, DEAL_REVIEWS, DEAL_UA, DEAL_PICKS, dealTaste, pickDeals, dealReason, dealPickMoreMax } from './deals.js';
import { candidates, refreshDeals, moreDeals, dealsState, onDeals, SALE_MAX_PAGES } from './dealsync.js';
import { icon, coverImg, toast } from './ui.js';
import { store } from './store.js';
import { openGame } from './panel.js';
import { reviewTone, tasteTuner, bindTasteTuner, partLines } from './views.js';
import { chip, frow, fgroup, filterButton, activeRow, filterPanel, bindFilters, keepPanelScroll, registerPanelKeys } from './fpanel.js';

// Filters live for the session only.
const ui = { show: 'all', from: 'all', sort: 'record', minCut: 0, genre: '', minReview: 0, ua: '', pick: 'all', pickMore: 0 };
const TASTE_PICKS = ['taste'];
let mountedRoot = null;
let started = false;

const date = ms => new Date(ms).toLocaleDateString(getLang() === 'uk' ? 'uk-UA' : 'en-GB', { day: 'numeric', month: 'short' });
const monthY = ms => new Date(ms).toLocaleDateString(getLang() === 'uk' ? 'uk-UA' : 'en-GB', { month: 'short', year: 'numeric' });
const uah = k => fmtUah(k, getLang());

// Wishlist games (on sale or not) with their Steam tags: the "like my wishlist" taste.
function wishGames() {
  const cache = store.dealsCache();
  return candidates().filter(c => c.wishlist).map(c => {
    const p = cache.prices[c.appId]?.p;
    return { appId: c.appId, title: c.title || p?.name || `App ${c.appId}`, tagIds: p?.tagIds?.length ? p.tagIds : c.tagIds || [], genres: p?.genres || [] };
  });
}

// "№3 · 73% match · like Hades" under the tile; the full reason on hover.
const fmtNum = n => Number(n || 0).toLocaleString(getLang() === 'uk' ? 'uk-UA' : 'en-GB');
// Without a pick the hover still says why: the general taste, reviews, where the game comes from.
function why(r, i, taste, general) {
  const picked = ui.pick !== 'all';
  const x = dealReason(r, picked ? ui.pick : 'taste', picked ? taste : general);
  const full = [t(picked ? 'why.place' : 'why.placeList', { n: i + 1, sort: t('deals.sort.' + ui.sort) })];
  full.push(t(r.wishlist ? 'why.deal.wishlist' : 'why.deal.rec'));
  if (r.record) full.push(t('deals.record', { window: t('deals.window.' + r.record) }));
  const short = [];
  if (x.match !== undefined) { full.push(t('why.match', { p: x.match })); short.push(t('why.short.match', { p: x.match })); }
  if ((picked || ui.sort === 'match') && x.parts) full.push(...partLines(x.parts));
  if (r.reviewCount) full.push(t('why.reviews', { p: r.reviewPercent, n: fmtNum(r.reviewCount) }));
  if (x.step) {
    full.push(ui.pick === 'gems'
      ? t('why.gems', { min: x.step.minPercent, from: fmtNum(x.step.minCount), to: fmtNum(x.step.maxCount) })
      : t('why.acclaimed', { min: x.step.minPercent, from: fmtNum(x.step.minCount) }));
    short.push(t('why.short.reviews', { n: fmtNum(r.reviewCount) }));
  }
  if (x.like.length) { full.push(t('why.like', { list: x.like.join(', ') })); short.push(t('why.short.like', { title: x.like[0] })); }
  if (x.genres.length) full.push(t('why.genres', { list: x.genres.map(genreName).join(', ') }));
  return { short: picked ? [`№${i + 1}`, ...short].join(' · ') : '', full: [...full, '', t('deals.openSteam')].join('\n') };
}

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

function tile(r, w = null) {
  const entry = r.entryId ? store.get(r.entryId) : null;
  const covers = entry ? coverUrls(entry) : coverUrls({ steamAppId: r.appId, steam: { cover: r.cover, header: r.header } });
  const itad = safeUrl(`https://isthereanydeal.com/search/?q=${encodeURIComponent(r.title)}`);
  return `<div class="tile deal${r.record ? ' rec-' + r.record : ''}">
    <a class="deal-link" href="${esc(safeUrl(steamStoreUrl(r.appId)))}" target="_blank" rel="noopener noreferrer" title="${esc(w ? w.full : t('deals.openSteam'))}">
      <div class="cover">${coverImg(covers, r.title)}
        <span class="cut">−${r.pct}%</span>
        ${r.record || r.uaOfficial ? `<span class="badges">${r.record ? `<span class="badge rec-badge">${esc(t('deals.recordShort.' + r.record))}</span>` : ''}${r.uaOfficial ? `<span class="badge mark-uaOfficial" title="${esc(t(r.uaAudio ? 'card.uaAudio' : 'mark.uaOfficial'))}">UA</span>` : ''}</span>` : ''}
      </div>
      <span class="tile-name"><span>${esc(r.title)}</span></span>
      ${w?.short ? `<span class="tile-why">${esc(w.short)}</span>` : ''}
    </a>
    <div class="deal-price"><b>${esc(uah(r.final))}</b> <s class="muted">${esc(uah(r.original))}</s></div>
    ${reviewLine(r)}
    ${r.ends ? `<div class="small muted">${esc(t('deals.ends', { date: date(r.ends) }))}</div>` : ''}
    ${!w?.short && r.rec && r.because?.length ? `<div class="small muted">${esc(t('recs.because', { games: r.because.join(', ') }))}</div>` : ''}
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

// One "Show more" button: first the next share of deals already found
// (wider pick), then, once those run out, a search of further Steam sale pages.
function moreBtn(canWiden) {
  const sale = store.dealsCache().sale;
  const canSearch = sale && !sale.end && sale.pages < SALE_MAX_PAGES;
  if (!canWiden && !canSearch) return sale ? `<p class="muted small deal-more">${esc(t('deals.noMore'))}</p>` : '';
  const busy = !canWiden && dealsState.busy;
  return `<div class="deal-more"><button type="button" class="btn" id="deal-more" ${busy ? 'disabled' : ''}>${esc(t(busy ? 'deals.searching' : 'deals.more'))}</button></div>`;
}

let panelOpen = false;
registerPanelKeys('#deals', { isOpen: () => panelOpen, setOpen: on => { panelOpen = on; }, redraw: () => mountedRoot && renderDeals(mountedRoot) });

function resetDealFilters() { Object.assign(ui, { from: 'all', minCut: 0, minReview: 0, ua: '', genre: '' }); }

// Filters that narrow the list, as removable chips.
function dealActive() {
  const out = [];
  if (ui.from !== 'all') out.push({ label: `${t('deals.fromLabel')}: ${t('deals.from.' + ui.from)}`, unset: () => { ui.from = 'all'; } });
  if (ui.minCut) out.push({ label: t('deals.cutFrom', { n: ui.minCut }), unset: () => { ui.minCut = 0; } });
  if (ui.minReview) out.push({ label: t('deals.reviewFrom', { n: ui.minReview }), unset: () => { ui.minReview = 0; } });
  if (ui.ua) out.push({ label: t('deals.ua.' + ui.ua), unset: () => { ui.ua = ''; } });
  if (ui.genre) out.push({ label: genreName(ui.genre), unset: () => { ui.genre = ''; } });
  return out;
}

function dealPanelBody(genres) {
  const opt = (key, value, label) => chip(ui[key] === value, `data-dset="${key}" data-val="${esc(String(value))}"`, label);
  return fgroup(1, t('deals.fromLabel'), `<div class="chips">${DEAL_FROM.map(v => opt('from', v, t('deals.from.' + v))).join('')}</div>`)
    + fgroup(2, t('deals.cutLabel'), `<div class="chips">${DEAL_CUTS.map(c => opt('minCut', c, c ? t('deals.cutFrom', { n: c }) : t('deals.cutAny'))).join('')}</div>`)
    + fgroup(3, t('deals.gameLabel'), frow(t('deals.reviewLabel'), DEAL_REVIEWS.map(v => opt('minReview', v, v ? t('deals.reviewFrom', { n: v }) : t('deals.reviewAny'))).join(''))
      + frow(t('deals.uaLabel'), DEAL_UA.map(v => opt('ua', v, t('deals.ua.' + (v || 'any')))).join(''))
      + frow(t('deals.genreLabel'), [opt('genre', '', t('deals.genreAny')), ...genres.map(g => chip(ui.genre === g.genre, `data-dset="genre" data-val="${esc(g.genre)}"`, genreName(g.genre), g.count))].join('')));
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
  const filtered = filterDeals(every, ui);
  // Picks: each chip's count follows the other filters.
  const wish = wishGames();
  const opts = { genre: ui.genre, tasteOff: store.settings.view?.tasteOff || [] };
  const tastes = {};
  const tasteOf = p => (tastes[p] ||= dealTaste(p, store.list(), wish, opts));
  const base = () => filtered;
  const pickN = Object.fromEntries(DEAL_PICKS.map(p => [p, pickDeals(base(p), p, tasteOf(p), 0).length]));
  const taste = ui.pick !== 'all' ? tasteOf(ui.pick) : null;
  const picked = ui.pick === 'all' ? filtered : pickDeals(base(ui.pick), ui.pick, taste, ui.pickMore);
  if (ui.sort === 'match') { const m = TASTE_PICKS.includes(ui.pick) ? taste : tasteOf('taste'); for (const r of picked) r.match = m.match(r); }
  const list = sortDeals(picked, ui.sort);
  const moreMax = dealPickMoreMax(ui.pick);
  const canWiden = Boolean(moreMax && ui.pickMore < moreMax && pickDeals(base(ui.pick), ui.pick, taste, moreMax).length > list.length);
  const seg = (key, values, label) => `<div class="seg" role="group" aria-label="${esc(t(label))}">${values.map(v =>
    `<button type="button" data-${key}="${v}" class="${ui[key] === v ? 'on' : ''}" aria-pressed="${ui[key] === v}">${esc(t(`deals.${key}.${v}`))}</button>`).join('')}</div>`;
  const items = dealActive();
  const restore = keepPanelScroll(root);
  root.innerHTML = `
  <section class="page-head">
    <h1>${esc(t('nav.deals'))} <small class="muted">${list.length === every.length ? every.length : `${list.length} / ${every.length}`}</small></h1>
    <p class="muted small">${esc(t('deals.hint'))}${ignoredLink()}</p>
  </section>
  <section class="toolbar">
    ${seg('show', DEAL_SHOW, 'deals.show')}
    <label class="field sortsel">${icon('sort')}<select id="deal-sort" aria-label="${esc(t('deals.sortLabel'))}">
      ${DEAL_SORTS.map(s => `<option value="${s}"${s === ui.sort ? ' selected' : ''}>${esc(t('deals.sort.' + s))}</option>`).join('')}
    </select></label>
    ${filterButton(panelOpen, items.length)}
    <button type="button" class="btn ghost" id="deal-refresh" ${dealsState.busy ? 'disabled' : ''}>${esc(t('deals.refresh'))}</button>
  </section>
  <div class="stabs" role="group" aria-label="${esc(t('pick.title'))}">
    ${chip(ui.pick === 'all', 'data-dpick="all"', t('deals.from.all'), filtered.length, 'stab')}
    ${DEAL_PICKS.map(k => chip(ui.pick === k, `data-dpick="${k}" title="${esc(t((k === 'taste' ? 'deals.pick.taste' : 'pick.' + k) + '.hint'))}"`, t(k === 'taste' ? 'deals.pick.taste' : 'pick.' + k), pickN[k], 'stab')).join('')}
  </div>
  ${ui.pick === 'taste' || ui.sort === 'match' ? `<div class="deal-taste">${tasteTuner({ tasteOff: opts.tasteOff }, true)}</div>` : ''}
  ${activeRow(items)}
  <p class="muted small deal-status" aria-live="polite">${esc(status({ watched }))}</p>
  ${list.length ? `<div class="grid deals">${list.map((r, i) => tile(r, why(r, i, taste, tasteOf('taste')))).join('')}</div>`
    : `<div class="empty"><p>${esc(t(dealsState.busy ? 'deals.loading' : every.length ? 'deals.noneFiltered' : 'deals.none'))}</p></div>`}
  ${moreBtn(canWiden)}
  ${panelOpen ? filterPanel({ body: dealPanelBody(genres), shown: list.length, canReset: items.length > 0 }) : ''}`;

  root.querySelectorAll('[data-show]').forEach(b => { b.onclick = () => { ui.show = b.dataset.show; renderDeals(root); }; });
  restore();
  const redraw = () => renderDeals(root);
  bindFilters(root, { open: panelOpen, setOpen: on => { panelOpen = on; }, items, reset: resetDealFilters, redraw });
  root.querySelector('#deal-sort').onchange = e => { ui.sort = e.target.value; redraw(); };
  root.querySelectorAll('[data-dset]').forEach(b => {
    b.onclick = () => {
      const k = b.dataset.dset, raw = b.dataset.val;
      const v = typeof ui[k] === 'number' ? Number(raw) || 0 : raw;
      ui[k] = ui[k] === v ? (typeof ui[k] === 'number' ? 0 : k === 'from' ? 'all' : '') : v;
      redraw();
    };
  });
  root.querySelectorAll('[data-dpick]').forEach(b => {
    b.onclick = () => {
      const k = b.dataset.dpick;
      ui.pickMore = 0;
      if (ui.pick === k || k === 'all') ui.pick = 'all';
      else { ui.pick = k; if (TASTE_PICKS.includes(k)) ui.sort = 'match'; }
      renderDeals(root);
    };
  });
  bindTasteTuner(root);
  const more = root.querySelector('#deal-more');
  if (more) more.onclick = () => {
    if (canWiden) { ui.pickMore++; renderDeals(root); return; }
    moreDeals().then(n => { if (n === 0) toast(t('deals.noMore')); });
  };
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
