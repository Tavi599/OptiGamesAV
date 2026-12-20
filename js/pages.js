// "Play next" (the priority queue), "Collections" and "Statistics" screens.
import { t, genreName, getLang } from './i18n.js';
import { esc, fmtHours, fmtScore, coverUrls } from './logic.js';
import { computeStats, statGames } from './stats.js';
import { playedIn } from './playlog.js';
import { visibleGames } from './filters.js';
import { priorityList, priorityPatches, collectionView, collectionGames, isHandList, toggleInList, newCollectionId } from './lists.js';
import { pickerHtml, bindPicker, resetPicker } from './picker.js';
import { icon, coverImg, toast } from './ui.js';
import { store } from './store.js';
import { openGame } from './panel.js';
import { reviewTone, viewLabels, card as gameCard, openFiltersNext } from './views.js';
import { chip, fgroup, filterButton, activeRow, filterPanel, bindFilters, keepPanelScroll, registerPanelKeys } from './fpanel.js';
import { DECK_KEYS } from './filters.js';
import { SHELVES } from './schema.js';
import { tasteWeights, seedSets, setsParam, rankRecs, sanitizeRecsView, entryFromRec, RECS_DECK, RECS_REVIEWS, RECS_SORTS, MIN_REVIEW_COUNT } from './recs.js';
import { entryGenres } from './genres.js';
import { discover, proxyReady } from './steam.js';
import { entryId, steamStoreUrl } from './logic.js';
import { ignoredLink } from './ignoredview.js';

// "Priority": the play-next queue as covers, like the library; the place
// number sits on the cover, moving buttons under it. "Add games" opens the
// picker: a tap on a cover puts the game in the queue or takes it out.
let prioPicking = false;
export function renderPriority(root) {
  const all = store.list();
  const list = priorityList(all);
  if (prioPicking) {
    root.innerHTML = `
    <section class="page-head">
      <button type="button" class="linkbtn back" id="pick-back">${icon('back')}${esc(t('prio.title'))}</button>
      <h1>${esc(t('prio.add'))}</h1>
    </section>
    ${pickerHtml(all, e => e.priority > 0, list.length)}`;
    const leave = () => { prioPicking = false; resetPicker(); renderPriority(root); };
    root.querySelector('#pick-back').onclick = leave;
    bindPicker(root, { all, isOn: e => e.priority > 0, done: leave,
      toggle: id => { const e = store.get(id); store.saveMany(priorityPatches(store.list(), id, e?.priority > 0 ? 'remove' : 'add')); } });
    return;
  }
  const btn = (act, e, label, sym, off) => `<button type="button" class="rb sm" data-act="${act}" data-id="${esc(e.id)}" title="${esc(label)}" aria-label="${esc(label + ': ' + e.title)}"${off ? ' disabled' : ''}>${sym}</button>`;
  root.innerHTML = `
  <section class="page-head">
    <h1>${esc(t('prio.title'))} <small class="muted">${list.length}</small></h1>
    <p class="muted small">${esc(t('prio.hint'))}</p>
  </section>
  <section class="toolbar"><button type="button" class="btn primary" id="prio-add">${icon('plus')}${esc(t('prio.add'))}</button></section>
  ${list.length ? `<ol class="grid pgrid">${list.map((e, i) => `<li class="ptile${i === 0 ? ' next' : ''}">
      <span class="prank" aria-hidden="true">${i + 1}</span>
      ${gameCard(e)}
      <span class="pbtns">
        ${btn('top', e, t('prio.top'), '⤒', i === 0)}
        ${btn('up', e, t('prio.up'), '↑', i === 0)}
        ${btn('down', e, t('prio.down'), '↓', i === list.length - 1)}
        ${btn('remove', e, t('prio.remove'), icon('close'), false)}
      </span>
    </li>`).join('')}</ol>`
    : `<div class="empty"><p>${esc(t('prio.empty'))}</p></div>`}`;

  root.querySelector('#prio-add').onclick = () => { prioPicking = true; renderPriority(root); scrollTo(0, 0); };
  root.querySelectorAll('[data-open]').forEach(b => { b.onclick = () => openGame(b.dataset.open); });
  root.querySelectorAll('[data-act]').forEach(b => {
    b.onclick = () => {
      const { id, act } = b.dataset;
      store.saveMany(priorityPatches(store.list(), id, act));
      // Keep the keyboard on the same game after the redraw.
      const again = root.querySelector(`[data-act="${act}"][data-id="${CSS.escape(id)}"]:not([disabled])`) || root.querySelector(`[data-open="${CSS.escape(id)}"]`);
      again?.focus();
    };
  });
}

// "Collections": saved filter sets and hand-made lists, as shelves of covers.
let colOpen = ''; // id of the hand-made list shown
let colPicking = false;
export function renderCollections(root) {
  const all = store.list();
  const cols = store.settings.collections;
  const open = cols.find(c => c.id === colOpen && isHandList(c));
  if (open) { renderHandList(root, all, open); return; }
  colOpen = ''; colPicking = false;
  root.innerHTML = `
  <section class="page-head">
    <h1>${esc(t('col.title'))} <small class="muted">${cols.length}</small></h1>
    <p class="muted small">${esc(t('col.hint2'))}</p>
  </section>
  <div class="colgrid">${cols.map(c => {
    const games = collectionGames(all, c);
    const covers = games.slice(0, 4).map(e => `<span>${coverImg(coverUrls(e), e.title)}</span>`).join('') + '<span></span>'.repeat(Math.max(0, 4 - games.length));
    const tags = isHandList(c) ? [t('col.handmade')] : viewLabels(c.view);
    return `<div class="colcard">
      <button type="button" class="colopen" data-col="${esc(c.id)}">
        <span class="colcovers">${covers}</span>
        <span class="colname"><b>${esc(c.name)}</b><small>${esc(t('lib.count', { n: games.length }))}</small></span>
        <span class="coltags${isHandList(c) ? ' hand' : ''}">${(tags.length ? tags : [t('col.all')]).slice(0, 6).map(x => `<i>${esc(x)}</i>`).join('')}${tags.length > 6 ? `<i>+${tags.length - 6}</i>` : ''}</span>
      </button>
      <button type="button" class="rb sm coldel" data-del="${esc(c.id)}" title="${esc(t('col.delete'))}" aria-label="${esc(t('col.delete') + ': ' + c.name)}">${icon('trash')}</button>
    </div>`;
  }).join('')}
    <form class="colnew" id="col-new">
      ${icon('plus')}<b>${esc(t('col.new'))}</b>
      <input class="inp" id="col-new-name" maxlength="60" required placeholder="${esc(t('col.name.ph'))}" aria-label="${esc(t('col.name'))}">
      <button type="submit" class="btn primary">${esc(t('col.pickGames'))}</button>
      <a href="#" class="linkbtn small" id="col-new-filters">${esc(t('col.fromFilters'))}</a>
    </form>
  </div>`;

  root.querySelector('#col-new').onsubmit = e => {
    e.preventDefault();
    const name = root.querySelector('#col-new-name').value.trim();
    if (!name) return;
    const c = { id: newCollectionId(), name, view: {}, ids: [] };
    colOpen = c.id; colPicking = true;
    store.setCollections([...store.settings.collections, c]);
    scrollTo(0, 0);
  };
  root.querySelector('#col-new-filters').onclick = e => { e.preventDefault(); store.setSetting('libMode', 'all'); openFiltersNext(); location.hash = ''; };
  root.querySelectorAll('[data-col]').forEach(b => {
    b.onclick = () => {
      const c = store.settings.collections.find(x => x.id === b.dataset.col);
      if (!c) return;
      if (isHandList(c)) { colOpen = c.id; colPicking = false; renderCollections(root); scrollTo(0, 0); return; }
      store.setSetting('libMode', 'all');
      store.setView(collectionView(c.view));
      location.hash = '';
    };
  });
  root.querySelectorAll('[data-del]').forEach(b => { b.onclick = () => deleteCollection(b.dataset.del); });
}

function deleteCollection(id) {
  const before = store.settings.collections;
  const c = before.find(x => x.id === id);
  if (!c) return;
  store.setCollections(before.filter(x => x.id !== c.id));
  toast(t('col.deleted', { name: c.name }), { action: t('undo'), onAction: () => store.setCollections(before) });
}

// A hand-made list: its covers, or the picker to add and remove games.
function renderHandList(root, all, c) {
  const games = collectionGames(all, c);
  const save = next => store.setCollections(store.settings.collections.map(x => (x.id === c.id ? next : x)));
  const head = `<section class="page-head">
      <button type="button" class="linkbtn back" id="col-back">${icon('back')}${esc(t('col.title'))}</button>
      <h1>${esc(c.name)} <small class="muted">${games.length}</small></h1>
    </section>`;
  if (colPicking) {
    const inList = new Set(c.ids);
    root.innerHTML = head + pickerHtml(all, e => inList.has(e.id), games.length,
      `<label class="field colrename"><span class="sr">${esc(t('col.name'))}</span><input id="col-name" maxlength="60" value="${esc(c.name)}" aria-label="${esc(t('col.name'))}"></label>`);
    bindPicker(root, { all, isOn: e => inList.has(e.id), toggle: id => save(toggleInList(c, id)), done: () => { colPicking = false; renderCollections(root); } });
    root.querySelector('#col-name').onchange = e => { const name = e.target.value.trim(); if (name) save({ ...c, name }); };
  } else {
    root.innerHTML = head + `
    <section class="toolbar">
      <button type="button" class="btn primary" id="col-edit">${icon('plus')}${esc(t('col.editGames'))}</button>
      <button type="button" class="btn ghost" id="col-del">${icon('trash')}${esc(t('col.delete'))}</button>
    </section>
    ${games.length ? `<div class="grid">${games.map(e => gameCard(e)).join('')}</div>`
      : `<div class="empty"><p>${esc(t('col.handEmpty'))}</p></div>`}`;
    root.querySelector('#col-edit').onclick = () => { colPicking = true; renderCollections(root); };
    root.querySelector('#col-del').onclick = () => { colOpen = ''; deleteCollection(c.id); };
    root.querySelectorAll('[data-open]').forEach(b => { b.onclick = () => openGame(b.dataset.open); });
  }
  root.querySelector('#col-back').onclick = () => { colOpen = ''; colPicking = false; resetPicker(); renderCollections(root); scrollTo(0, 0); };
}

// "Statistics": numbers about the list. Bars lead to the library with that filter.
let statsFamily = false; // count the Steam family library too
let statsPeriod = 'twoWeeks'; // "played lately" card: twoWeeks | fourWeeks
export function renderStats(root) {
  const all = store.list();
  const hasFamily = all.some(e => e.family);
  const withFamily = hasFamily && statsFamily;
  const s = computeStats(statGames(all, withFamily));
  const hours = m => fmtHours(m) || '0';
  const tile = (label, value, sub = '') => `<div class="stile"><span class="small muted">${esc(label)}</span><b>${esc(value)}</b>${sub ? `<span class="small muted">${esc(sub)}</span>` : ''}</div>`;
  // One horizontal bar; `go` = library filter as JSON in data-go.
  const bar = (label, n, max, extra, go, dot = '') => {
    const inner = `<span class="sbar-label">${dot}${esc(label)}</span>
      <span class="sbar-track"><i class="${go?.status ? 'st-' + go.status : ''}" data-w="${max && n ? Math.max(2, Math.round(n / max * 100)) : 0}"></i></span>
      <span class="sbar-n">${esc(n)}${extra ? ` <small class="muted">${esc(extra)}</small>` : ''}</span>`;
    return go ? `<button type="button" class="sbar" data-go='${esc(JSON.stringify(go))}'>${inner}</button>` : `<div class="sbar">${inner}</div>`;
  };
  const cap = x => x.charAt(0).toUpperCase() + x.slice(1);
  const maxOf = list => Math.max(0, ...list.map(r => r.count));
  const gameRow = (e, right) => `<li><button type="button" class="srow" data-open="${esc(e.id)}">
      <span class="qcover">${coverImg(coverUrls(e), e.title)}</span>
      <span class="srow-t">${esc(e.title)}</span><b>${esc(right)}</b></button></li>`;
  const card = (title, body, wide = false) => `<section class="scard${wide ? ' wide' : ''}"><h2>${esc(title)}</h2>${body}</section>`;
  const none = `<p class="muted small">${esc(t('stats.none'))}</p>`;
  // Top games as a row of covers, like the library's overview.
  const shelf = (key, games) => games.length ? `<section class="orow">
      <div class="orow-head"><h2>${esc(t(key))}</h2></div>
      <div class="orow-list">${games.map(e => gameCard(e)).join('')}</div>
    </section>` : '';
  const genres = s.genres.slice(0, 12);
  const deckRows = [['verified', 3], ['playable', 2], ['unsupported', 1], ['unknown', 0]];

  // Played lately: from the play log of this device plus Steam's two-week numbers.
  function recentCard() {
    const p = playedIn(store.playlog(), statsPeriod);
    const rows = p.games.map(g => ({ e: store.get(g.id), minutes: g.minutes })).filter(r => r.e);
    const total = rows.reduce((a, r) => a + r.minutes, 0);
    const seg = `<div class="seg" role="group" aria-label="${esc(t('stats.period'))}">${['twoWeeks', 'fourWeeks'].map(k =>
      `<button type="button" data-period="${k}" class="${k === statsPeriod ? 'on' : ''}" aria-pressed="${k === statsPeriod}">${esc(t('stats.period.' + k))}</button>`).join('')}</div>`;
    const since = new Date(p.since).toLocaleDateString(getLang() === 'uk' ? 'uk-UA' : 'en-GB', { day: 'numeric', month: 'long' });
    return `<section class="scard wide">
      <div class="scard-head"><h2>${esc(t('stats.recent'))}${rows.length ? ` <small class="muted">${esc(hours(total))} ${esc(t('h'))} · ${esc(t('lib.count', { n: rows.length }))}</small>` : ''}</h2>${seg}</div>
      ${rows.length ? `<ol class="slist cols">${rows.map(r => gameRow(r.e, `${hours(r.minutes)} ${t('h')}`)).join('')}</ol>` : `<p class="muted small">${esc(t('stats.recent.none'))}</p>`}
      ${p.complete ? '' : `<p class="muted small">${esc(t('stats.recent.partial', { date: since }))}</p>`}
    </section>`;
  }

  root.innerHTML = `
  <section class="page-head stats-head">
    <div><h1>${esc(t('stats.title'))}</h1>
    <p class="muted small">${esc(t('stats.hint'))}</p></div>
    ${hasFamily ? `<div class="seg" role="group" aria-label="${esc(t('stats.scope'))}">
      <button type="button" data-fam="0" class="${withFamily ? '' : 'on'}" aria-pressed="${!withFamily}">${esc(t('stats.own'))}</button>
      <button type="button" data-fam="1" class="${withFamily ? 'on' : ''}" aria-pressed="${withFamily}">${esc(t('stats.withFamily'))}</button>
    </div>` : ''}
  </section>
  ${!s.total ? `<div class="empty"><p>${esc(t('stats.empty'))}</p><a class="btn primary" href="#">${esc(t('nav.library'))}</a></div>` : `
  <div class="stiles">
    ${tile(t('stats.games'), s.total, withFamily ? t('stats.familyN', { n: s.family }) : '')}
    ${tile(t('stats.hours'), hours(s.minutes))}
    ${tile(t('stats.played'), s.played, t('stats.never', { n: s.neverPlayed }))}
    ${tile(t('stats.avgScore'), s.avgScore === null ? '—' : fmtScore(s.avgScore) || String(s.avgScore), t('stats.scoredN', { n: s.scored }))}
    ${tile(t('favorite'), s.favorites)}
    ${tile(t('nav.priority'), s.queued)}
  </div>
  ${recentCard()}
  ${shelf('stats.topHours', s.topHours)}
  ${shelf('stats.topScore', s.topScore)}
  <div class="sgrid">
    ${card(t('card.status'), s.byStatus.map(r => bar(t('status.' + r.key), r.count, maxOf(s.byStatus),
      r.minutes ? `${hours(r.minutes)} ${t('h')}` : '', { status: r.key }, `<i class="dot st-${r.key}"></i>`)).join(''))}
    ${card(t('stats.scores'), s.scored ? `<div class="scols">${s.scores.slice().reverse().map(r =>
      bar(String(r.key), r.count, maxOf(s.scores), '', null)).join('')}</div>` : none)}
    ${card(t('stats.genres'), genres.length ? genres.map(r => bar(genreName(r.key), r.count, maxOf(genres),
      r.avgScore === null ? '' : `★ ${fmtScore(r.avgScore) || r.avgScore}`, { genres: [r.key] })).join('') : none)}
    ${card(t('stats.marks'), '<div class="swide">' +  s.marks.map(r => bar(t('mark.' + r.key), r.count, s.total, '', r.key === 'uaOfficial' ? { ua: 'official' } : r.key === 'uaFanTranslation' ? { ua: 'fan' } : { marks: [r.key] })).join('')
      + `<h3>Steam Deck</h3>` + deckRows.map(([k, v]) => bar(cap(t('deck.' + v).replace(/^Steam Deck: /, '')), s.deck[k], s.total, '', null)).join('')
      + `<h3>${esc(t('stats.sources'))}</h3>` + s.sources.filter(r => r.count).map(r => bar(t('source.' + r.key), r.count, s.total, '', { shelves: [r.key] })).join('') + '</div>')}
  </div>`}`;

  // Widths through the CSSOM: the page's CSP forbids inline style attributes.
  root.querySelectorAll('[data-w]').forEach(i => { i.style.width = i.dataset.w + '%'; });
  root.querySelectorAll('[data-period]').forEach(b => { b.onclick = () => { statsPeriod = b.dataset.period; renderStats(root); }; });
  root.querySelectorAll('[data-fam]').forEach(b => { b.onclick = () => { statsFamily = b.dataset.fam === '1'; renderStats(root); }; });
  root.querySelectorAll('[data-open]').forEach(b => { b.onclick = () => openGame(b.dataset.open); });
  root.querySelectorAll('[data-go]').forEach(b => {
    b.onclick = () => {
      store.setView({ ...collectionView({}), shelves: SHELVES.filter(x => withFamily || x !== 'family'), ...JSON.parse(b.dataset.go) });
      location.hash = '';
    };
  });
}

// "Recommendations": new games from the Steam store like the ones the person
// loves. Candidates are cached on this device for RECS_TTL; a new taste (other
// tag sets) asks again.
const RECS_TTL = 12 * 3600 * 1000;
const STEAM_ASSETS = 'https://shared.akamai.steamstatic.com/store_item_assets';
const recState = { busy: false, error: '' };
let recRoot = null;
const hiddenFromOffers = id => Boolean(store.hiddenFromOffers?.(id));

function loadRecs(param, force = false) {
  const cache = store.recsCache();
  const fresh = cache && cache.sets === param && Date.now() - (cache.at || 0) < RECS_TTL;
  if (recState.busy || !proxyReady() || (fresh && !force)) return;
  recState.busy = true; recState.error = '';
  discover(param)
    .then(items => store.setRecsCache({ at: Date.now(), sets: param, items }))
    .catch(e => { recState.error = e.code || 'other'; })
    .finally(() => { recState.busy = false; if (recRoot && location.hash === '#recs') renderRecs(recRoot); });
}

const recCovers = it => [it.cover && `${STEAM_ASSETS}/${it.cover}`, `${STEAM_ASSETS}/steam/apps/${it.appId}/library_600x900.jpg`,
  it.header && `${STEAM_ASSETS}/${it.header}`, `${STEAM_ASSETS}/steam/apps/${it.appId}/header.jpg`].filter(Boolean);

// Hover on the cover: why the game is in the list and at its place (like the library's picks).
const num = n => Number(n || 0).toLocaleString(getLang() === 'uk' ? 'uk-UA' : 'en-GB');
function recWhy({ item: it, because, match }, i, view) {
  const lines = [t('why.placeList', { n: i + 1, sort: t('recs.sort.' + view.sort) })];
  if (view.sort === 'match') lines.push(t('why.recs.score'));
  if (match !== undefined) lines.push(t('why.match', { p: Math.round(match * 100) }));
  if (because.length) lines.push(t('why.like', { list: because.map(e => e.title).join(', ') }));
  const mine = entryGenres({ genres: it.genres || [], steam: { tagIds: it.tagIds || [] } });
  const shared = [...new Set(because.flatMap(e => [...entryGenres(e)]))].filter(g => mine.has(g)).slice(0, 3);
  if (shared.length) lines.push(t('why.genres', { list: shared.map(genreName).join(', ') }));
  if (it.reviewCount) lines.push(t('why.reviews', { p: it.reviewPercent, n: num(it.reviewCount) }));
  lines.push(t('why.recs.bar', { min: view.minReview || 0, count: MIN_REVIEW_COUNT }));
  if (view.deck !== 'all') lines.push(t('why.recs.deck', { deck: t('recs.deck.' + view.deck) }));
  if (view.ua) lines.push(t('why.recs.ua'));
  return [...lines, '', t('recs.open')].join('\n');
}

// Line under the name, like library cards: reviews · price.
function recMeta(it, price) {
  const parts = [];
  if (it.reviewPercent) parts.push(`<span class="rv-${reviewTone(it.reviewPercent)}" title="${esc(t('review.' + it.reviewScore) + ' · ' + t('recs.reviews', { n: it.reviewCount.toLocaleString(getLang() === 'uk' ? 'uk-UA' : 'en-GB') }))}">${it.reviewPercent}%</span>`);
  if (price) parts.push(`<span>${it.discount ? `<b class="mcut">−${it.discount}%</b> ` : ''}${esc(price)}</span>`);
  return parts.length ? `<span class="tile-meta">${parts.join('<i aria-hidden="true">·</i>')}</span>` : '';
}

let recPanel = false;
registerPanelKeys('#recs', { isOpen: () => recPanel, setOpen: on => { recPanel = on; }, redraw: () => recRoot && renderRecs(recRoot) });

function recActive(view, setView) {
  const out = [];
  if (view.deck !== 'all') out.push({ label: t('recs.deck.' + view.deck), unset: () => setView({ deck: 'all' }) });
  if (view.minReview) out.push({ label: t('recs.minReview.n', { n: view.minReview }), unset: () => setView({ minReview: 0 }) });
  if (view.ua) out.push({ label: t('mark.uaOfficial'), unset: () => setView({ ua: false }) });
  return out;
}

function recCard(r, i, view) {
  const { item: it, because } = r;
  const deck = DECK_KEYS[it.deck] || 'unknown';
  const price = it.free ? t('recs.free') : it.price;
  return `<div class="tile rec">
    <a class="cover" href="${esc(steamStoreUrl(it.appId))}" target="_blank" rel="noopener noreferrer" title="${esc(recWhy(r, i, view))}">${coverImg(recCovers(it), it.name)}
      <span class="badges">${deck !== 'unknown' ? `<span class="badge deck dk-${deck}" title="${esc('Steam Deck: ' + t('deck.cat.' + deck))}">${icon('deck')}</span>` : ''}${it.uaOfficial ? `<span class="badge mark-uaOfficial" title="${esc(t('mark.uaOfficial'))}">${esc(t('mark.uaOfficial.short'))}</span>` : ''}</span>
    </a>
    <span class="tile-name"><span>${esc(it.name)}</span></span>
    ${recMeta(it, price)}
    ${because.length ? `<span class="small muted rec-why">${esc(t('recs.because', { games: because.map(e => e.title).join(', ') }))}</span>` : ''}
    <span class="rec-btns">
      <button type="button" class="btn sm" data-add="${it.appId}" title="${esc(t('recs.add.title'))}">${icon('plus')}${esc(t('status.considering'))}</button>
      ${store.setIgnored ? `<button type="button" class="btn sm ghost" data-ignore="${it.appId}">${esc(t('recs.ignore'))}</button>` : ''}
    </span>
  </div>`;
}

export function renderRecs(root) {
  recRoot = root;
  const view = sanitizeRecsView(store.settings.recsView);
  const all = store.all();
  const sets = seedSets(tasteWeights(all));
  const param = setsParam(sets);
  if (sets.length) loadRecs(param);
  const cache = store.recsCache();
  const items = cache?.items || {};
  const list = sets.length ? rankRecs(items, all, view, { hidden: hiddenFromOffers }) : [];
  const opt = (value, label, on) => `<option value="${esc(value)}"${on ? ' selected' : ''}>${esc(label)}</option>`;

  const setView = patch => { store.setSetting('recsView', sanitizeRecsView({ ...view, ...patch })); renderRecs(root); };
  const items0 = recActive(view, patch => store.setSetting('recsView', sanitizeRecsView({ ...view, ...patch })));
  const restore = keepPanelScroll(root);
  let body;
  if (!proxyReady()) body = `<div class="empty"><p>${esc(t('steam.noProxy'))}</p></div>`;
  else if (!sets.length) body = `<div class="empty"><p>${esc(t('recs.noTaste'))}</p><a class="btn primary" href="#">${esc(t('nav.library'))}</a></div>`;
  else if (recState.busy && !cache) body = `<div class="empty"><p>${esc(t('recs.loading'))}</p></div>`;
  else if (recState.error && !cache) body = `<div class="empty"><p class="err">${esc(t('steam.err.other'))}</p><button type="button" class="btn" id="recs-retry">${esc(t('recs.retry'))}</button></div>`;
  else if (!list.length) body = `<div class="empty"><p>${esc(t('recs.none'))}</p></div>`;
  else body = `<p class="count">${esc(t('lib.count', { n: list.length }))}${recState.busy ? ` · ${esc(t('recs.loading'))}` : ''}</p><div class="grid">${list.map((r, i) => recCard(r, i, view)).join('')}</div>`;

  root.innerHTML = `
  <section class="page-head">
    <h1>${esc(t('recs.title'))}</h1>
    <p class="muted small">${esc(t('recs.hint'))}${ignoredLink()}</p>
  </section>
  ${sets.length && proxyReady() ? `<section class="toolbar">
    <label class="field sortsel">${icon('sort')}<span class="sr">${esc(t('sort'))}</span><select id="recs-sort">${RECS_SORTS.map(k => opt(k, t('recs.sort.' + k), view.sort === k)).join('')}</select></label>
    ${filterButton(recPanel, items0.length)}
  </section>
  ${activeRow(items0)}` : ''}
  ${body}
  ${recPanel && sets.length && proxyReady() ? filterPanel({ shown: list.length, canReset: items0.length > 0, body:
    fgroup(1, t('filter.deck'), `<div class="chips">${RECS_DECK.map(k => chip(view.deck === k, `data-rdeck="${k}"`, t('recs.deck.' + k))).join('')}</div>`)
    + fgroup(2, t('recs.minReview'), `<div class="chips">${RECS_REVIEWS.map(n => chip(view.minReview === n, `data-rrev="${n}"`, n ? t('recs.minReview.n', { n }) : t('recs.minReview.any'))).join('')}</div>`)
    + fgroup(3, t('opt.uas'), `<div class="chips">${chip(view.ua, 'data-rua', t('mark.uaOfficial'))}</div>`) }) : ''}`;
  restore();

  const q = s => root.querySelector(s);
  const redraw = () => renderRecs(root);
  bindFilters(root, { open: recPanel, setOpen: on => { recPanel = on; }, items: items0, redraw,
    reset: () => store.setSetting('recsView', sanitizeRecsView({ ...view, deck: 'all', minReview: 0, ua: false })) });
  if (q('#recs-sort')) q('#recs-sort').onchange = e => setView({ sort: e.target.value });
  root.querySelectorAll('[data-rdeck]').forEach(b => { b.onclick = () => setView({ deck: b.dataset.rdeck }); });
  root.querySelectorAll('[data-rrev]').forEach(b => { b.onclick = () => setView({ minReview: Number(b.dataset.rrev) }); });
  if (q('[data-rua]')) q('[data-rua]').onclick = () => setView({ ua: !view.ua });
  if (q('#recs-retry')) q('#recs-retry').onclick = () => { loadRecs(param, true); renderRecs(root); };
  root.querySelectorAll('[data-add]').forEach(b => {
    b.onclick = () => {
      const it = items[b.dataset.add];
      if (!it) return;
      const id = entryId({ source: 'steam', steamAppId: it.appId });
      store.save(id, entryFromRec(it));
      toast(t('recs.added', { name: it.name }), { action: t('recs.openCard'), onAction: () => openGame(id) });
    };
  });
  root.querySelectorAll('[data-ignore]').forEach(b => {
    b.onclick = () => {
      const it = items[b.dataset.ignore];
      if (!it) return;
      store.setIgnored(it.appId, it.name, true);
      toast(t('recs.ignored', { name: it.name }), { action: t('undo'), onAction: () => store.setIgnored(it.appId, it.name, false) });
    };
  });
}
