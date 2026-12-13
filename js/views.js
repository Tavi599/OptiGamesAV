// Library screen: toolbar (search, status, filters, sort) and the cover grid.
import { t, genreName, genreGroupName, getLang } from './i18n.js';
import { isEpicExclusive } from './epic.js';
import { CRITERIA, DEAL_CRITERIA, sanitizeTasteOff } from './taste.js';
import { genreGroups } from './genres.js';
import { STATUSES, MARKS, SHELVES, DEFAULT_SHELVES } from './schema.js';
import { esc, fmtScore, fmtHours, coverUrls, hasMark, uaFileId } from './logic.js';
import { SORTS, visibleGames, pickReason, tasteContext, statusCounts, favoriteCount, PICKS, pickMoreMax, pickCounts, MIN_REVIEWS, RANGES, sanitizeRanges, shelfCounts, viewShelves, toggleShelf, entryShelves, showStoreBadges, isFiltered, DEFAULT_VIEW, DECK_KEYS, deckKey, UA_KEYS, UA_MARKS } from './filters.js';
import { icon, coverImg, toast } from './ui.js';
import { store } from './store.js';
import { openGame } from './panel.js';
import { collectionView, newCollectionId } from './lists.js';
import { syncNow, syncState, proxyReady } from './steam.js';

// First visit (empty library): show how to bring the whole Steam library in.
function welcome() {
  const st = syncState;
  const profile = store.settings.steamProfile || '';
  let status = '';
  if (st.busy) status = `<p class="wstatus">${esc(t('welcome.loading'))}</p>`;
  else if (st.error) {
    const key = 'steam.err.' + st.error;
    status = `<p class="err">${esc(t(key) === key ? t('steam.err.other') : t(key))}</p>`;
  }
  return `<div class="welcome">
    <h2>${esc(t('welcome.title'))}</h2>
    <p class="muted">${esc(t('welcome.lead'))}</p>
    ${proxyReady() ? `<ol class="wsteps">
      <li>${esc(t('welcome.step1'))}</li>
      <li>${esc(t('welcome.step2'))}</li>
      <li>${esc(t('welcome.step3'))}</li>
    </ol>
    <form class="wform" id="w-form">
      <input class="inp" id="w-profile" value="${esc(profile)}" placeholder="${esc(t('steam.profile.ph'))}" aria-label="${esc(t('steam.profile'))}" ${st.busy ? 'disabled' : ''}>
      <button type="submit" class="btn primary" ${st.busy ? 'disabled' : ''}>${esc(t('welcome.import'))}</button>
    </form>
    ${status}
    <p class="small muted">${esc(t('welcome.privacy'))}</p>` : ''}
    <p class="small muted wor">${esc(t('welcome.manual'))}</p>
    <button type="button" class="btn ghost" id="add2">${icon('plus')}${esc(t('add.first'))}</button>
  </div>`;
}

const sameView = (a, b) => JSON.stringify(collectionView(a)) === JSON.stringify(collectionView(b));

// Badge tooltip: for a fan translation, also where it was found.
function markTitle(e, m) {
  if (m !== 'uaFanTranslation') return t('mark.' + m);
  const no = e.uaNotFan || [];
  const from = [e.uaFanTranslation && t('badge.uaFan.hand'), e.steam?.kuli && !no.includes('kuli') && 'KULI',
    e.steam?.uaFan && !no.includes(uaFileId(e.steam.uaFan)) && 'Steam'].filter(Boolean);
  return t('badge.uaFan.from', { from: from.join(', ') });
}
// Fan translation: a small round "UA" badge, yellow while only found
// automatically (KULI / Steam), green once the person confirmed it.
const markBadges = e => MARKS.filter(m => hasMark(e, m)).map(m => (m === 'uaFanTranslation'
  ? `<span class="badge mark-uaFanTranslation${e.uaFanTranslation ? ' ok' : ''}" title="${esc(markTitle(e, m))}">UA</span>`
  : `<span class="badge mark-${m}" title="${esc(markTitle(e, m))}">${esc(t(`mark.${m}.short`))}</span>`)).join('');

// Steam Deck category as a small coloured icon (nothing while Steam has not checked the game).
const deckBadge = e => {
  const k = deckKey(e);
  return k === 'unknown' ? '' : `<span class="badge deck dk-${k}" title="${esc('Steam Deck: ' + t('deck.cat.' + k))}">${icon('deck')}</span>`;
};

// Colour of the Steam review badge, like Steam's own: blue / yellow / red.
export const reviewTone = p => (p >= 70 ? 'good' : p >= 40 ? 'mixed' : 'bad');

// Which store a game is from (Steam, Epic or both), when both are shown.
const storeBadges = e => entryShelves(e).filter(x => x === 'steam' || x === 'epic')
  .map(x => `<span class="badge store st-${x}" title="${esc(t('source.' + x))}">${esc(t('shelf.badge.' + x))}</span>`).join('');

function card(e, stores = false, why = null) {
  const hours = fmtHours(e.playtimeMinutes);
  return `<button class="tile" type="button" data-open="${esc(e.id)}"${why ? ` title="${esc(why.full)}"` : ''}>
    <div class="cover">${coverImg(coverUrls(e), e.title)}
      ${e.score ? `<span class="score">${icon('star')}${esc(fmtScore(e.score))}</span>` : ''}
      <span class="badges">${stores ? storeBadges(e) : ''}${e.family ? `<span class="badge fam" title="${esc(t('family.badge.title'))}">${icon('family')}</span>` : ''}${e.favorite ? `<span class="badge fav" title="${esc(t('favorite'))}">${icon('bookmark')}</span>` : ''}${store.isRuDev(e.steamAppId, e) ? `<span class="badge ru" title="${esc(t('ru.title'))}">RU</span>` : ''}${deckBadge(e)}${markBadges(e)}</span>
      ${e.steam?.reviewPercent ? `<span class="review rv-${reviewTone(e.steam.reviewPercent)}" title="${esc(t('review.' + e.steam.reviewScore))}">${e.steam.reviewPercent}%</span>`
        : isEpicExclusive(e) ? `<span class="review rv-epic" title="${esc(t('epic.exclusive.hint'))}">${esc(t('epic.exclusive'))}</span>` : ''}
      ${hours ? `<span class="hours">${icon('clock')}${esc(hours)} ${esc(t('h'))}</span>` : ''}
    </div>
    <span class="tile-name"><i class="dot st-${e.status}"></i><span>${esc(e.title)}</span></span>
    ${why?.short ? `<span class="tile-why">${esc(why.short)}</span>` : ''}
  </button>`;
}

// Taste criteria, strongest first: "  • Like my favourites — 89% · like Hades".
// like: the label key of the "like" criterion (it depends on the pick).
export function partLines(parts, like = 'like') {
  if (!parts?.length) return [];
  const label = k => t('taste.' + (k === 'like' ? like : k));
  return [t('why.parts'), ...parts.map(p => {
    const pct = `${p.value < 0 ? '−' : ''}${Math.round(Math.abs(p.value) * 100)}%`;
    const more = p.like?.length ? t('why.short.like', { title: p.like[0] }) : p.genres?.length ? p.genres.map(genreName).join(', ') : '';
    return `  • ${label(p.key)} — ${pct}${more ? ' · ' + more : ''}`;
  })];
}

// Under a pick, every tile says why it is there: a short line (seen on phones too)
// and the full reason on hover. → (entry, index) → { short, full } | null.
const fmtNum = n => Number(n || 0).toLocaleString(getLang() === 'uk' ? 'uk-UA' : 'en-GB');
function pickWhy(all, view) {
  const pick = PICKS.includes(view.pick) || view.pick === 'taste' ? view.pick : '';
  // No pick, but sorted by taste match: the hover still explains the taste.
  if (!pick && view.sort === 'match') {
    const ctx = tasteContext(all, '', view);
    return (e, i) => {
      const r = pickReason(e, view, ctx, true);
      const full = [t('why.placeList', { n: i + 1, sort: t('sort.match') }), t('why.match', { p: r.match }), ...partLines(r.parts)];
      if (r.like?.length) full.push(t('why.like', { list: r.like.join(', ') }));
      if (r.genres?.length) full.push(t('why.genres', { list: r.genres.map(genreName).join(', ') }));
      if (r.n) full.push(t('why.reviews', { p: r.p, n: fmtNum(r.n) }));
      return { short: '', full: full.join('\n') };
    };
  }
  if (!pick) return () => null;
  // Gems and masterpieces: "similar to" comes from the whole taste (scores and favourites).
  const ctx = tasteContext(all, pick === 'gems' || pick === 'acclaimed' ? '' : pick === 'taste' ? 'likeScore' : pick, view);
  const sort = t('sort.' + view.sort);
  return (e, i) => {
    const r = pickReason(e, view, ctx);
    if (!r) return null;
    const full = [t('why.place', { n: i + 1, sort })];
    const short = [];
    if (r.match !== undefined) {
      full.push(t('why.match', { p: r.match }));
      short.push(t('why.short.match', { p: r.match }));
      full.push(...partLines(r.parts, pick === 'likeFav' ? 'likeFav' : 'likeScore'));
    } else if (r.step) {
      full.push(t('why.reviews', { p: r.p, n: fmtNum(r.n) }));
      full.push(r.pick === 'gems'
        ? t('why.gems', { min: r.step.minPercent, from: fmtNum(r.step.minCount), to: fmtNum(r.step.maxCount) })
        : t('why.acclaimed', { min: r.step.minPercent, from: fmtNum(r.step.minCount) }));
      short.push(t('why.short.reviews', { n: fmtNum(r.n) }));
    }
    if (r.like?.length) { full.push(t('why.like', { list: r.like.join(', ') })); short.push(t('why.short.like', { title: r.like[0] })); }
    if (r.genres?.length) full.push(t('why.genres', { list: r.genres.map(genreName).join(', ') }));
    if (r.match !== undefined && r.n) full.push(t('why.reviews', { p: r.p, n: fmtNum(r.n) }));
    return { short: `№${i + 1} · ${short.join(' · ')}`, full: full.join('\n') };
  };
}

// Taste tuning: switch parts of the taste off (kept per list, also when filters are reset).
// Shown while a taste pick or the "taste match" sort is on. The last part on cannot be switched off.
// deals: the Deals page's tuner (one taste pick, plus the wishlist part).
export function tasteTuner(view, deals = false) {
  const pick = deals ? '' : view.pick === 'taste' ? 'likeScore' : view.pick;
  if (!deals && !['likeFav', 'likeScore'].includes(pick) && view.sort !== 'match') return '';
  const parts = deals ? DEAL_CRITERIA : CRITERIA;
  const off = sanitizeTasteOff(view.tasteOff, parts);
  const onCount = parts.length - off.length;
  const like = pick === 'likeFav' ? 'likeFav' : pick === 'likeScore' ? 'likeScore' : 'like';
  return `<details class="dd taste-dd"><summary class="field${off.length ? ' on' : ''}">${icon('star')}${esc(t('taste.title'))}${off.length ? ` <small>${onCount}/${parts.length}</small>` : ''}</summary>
    <div class="pop taste-pop">
      ${parts.map(k => { const on = !off.includes(k); return `<label class="check"><input type="checkbox" data-taste="${k}"${on ? ' checked' : ''}${on && onCount === 1 ? ' disabled' : ''}> ${esc(t('taste.' + (k === 'like' ? like : k)))}</label>`; }).join('')}
      <p class="small muted">${esc(t('taste.hint'))}</p>
    </div>
  </details>`;
}

export function bindTasteTuner(root) {
  root.querySelectorAll('[data-taste]').forEach(c => {
    c.onchange = () => {
      // Parts not on this page (the wishlist part, outside Deals) keep their state.
      const here = [...root.querySelectorAll('[data-taste]')];
      const keep = (store.settings.view.tasteOff || []).filter(k => DEAL_CRITERIA.includes(k) && !here.some(x => x.dataset.taste === k));
      store.setView({ tasteOff: [...keep, ...here.filter(x => !x.checked).map(x => x.dataset.taste)] });
      root.querySelector('.taste-dd')?.setAttribute('open', '');
    };
  });
}

// Hover hint on a shelf switch: when that library was last synced / imported.
const SHELF_SYNC = { steam: 'steamLastSync', family: 'familyLastSync', epic: 'epicLastImport' };
const fmtDate = ms => new Date(ms).toLocaleString(getLang() === 'uk' ? 'uk-UA' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
function shelfSynced(x) {
  const key = SHELF_SYNC[x];
  if (!key) return '';
  // Imports made before the date was kept: the newest Epic game's "added" stands in.
  const at = Number(store.settings[key]) || (x === 'epic' ? Math.max(0, ...store.list().filter(e => e.source === 'epic').map(e => e.added || 0)) : 0);
  return ` title="${esc(at ? t('shelf.synced.' + x, { time: fmtDate(at) }) : t('shelf.never.' + x))}"`;
}

const chip = (on, attrs, label, count) =>
  `<button type="button" class="chip${on ? ' on' : ''}" ${attrs} aria-pressed="${on}">${esc(label)}${count !== undefined ? ` <small>${count}</small>` : ''}</button>`;

// Phones: the second filter row hides behind a "Filters" button.
let filtersOpen = false;

export function renderLibrary(root) {
  const view = store.settings.view;
  const all = store.list();
  const counts = statusCounts(all, view);
  const games = visibleGames(all, view);
  const why = pickWhy(all, view);
  const shelfN = shelfCounts(all, view);
  const pickN = pickCounts(all, view);
  const shown = viewShelves(view);
  const stores = showStoreBadges(view);
  // Shelf switches (Steam / Epic / other / family): appear once games sit on
  // more than one shelf; a shelf with no games gets no switch.
  const present = shelfCounts(all, { shelves: SHELVES });
  // Chip order as the person asked: Steam, + family, Epic, other.
  const usedShelves = ['steam', 'family', 'epic', 'other'].filter(x => present[x]);
  const familyChips = usedShelves.length > 1 ? `<div class="chips family-chips" role="group" aria-label="${esc(t('shelf.filter'))}">
      ${usedShelves.map(x => chip(shown.includes(x), `data-shelf="${x}"${shelfSynced(x)}`, t('shelf.' + x), shelfN[x])).join('')}
    </div>` : '';
  const sortOptions = SORTS.map(s => `<option value="${s.id}"${s.id === view.sort ? ' selected' : ''}>${esc(t('sort.' + s.id))}</option>`).join('');

  const active = store.settings.collections.find(c => sameView(c.view, view));
  const canSave = !active && isFiltered(view);
  const clean = store.settings.cleanCovers === true;
  const extraFilters = view.marks.length + view.genres.length + (view.source !== 'all' ? 1 : 0) + (DECK_KEYS.includes(view.deck) ? 1 : 0) + (UA_KEYS.includes(view.ua) ? 1 : 0) + (shown.join() !== DEFAULT_SHELVES.join() ? 1 : 0) + (PICKS.includes(view.pick) || view.pick === 'taste' ? 1 : 0) + (MIN_REVIEWS.includes(view.minReview) ? 1 : 0) + Object.keys(sanitizeRanges(view.ranges)).length;
  const ranges = sanitizeRanges(view.ranges);
  const nRanges = Object.keys(ranges).length;
  root.innerHTML = `
  ${active ? `<div class="colbar"><b>${esc(t('col.active', { name: active.name }))}</b><button type="button" class="linkbtn" id="col-close">${esc(t('col.close'))}</button></div>` : ''}
  <section class="toolbar">
    <label class="field search">${icon('search')}<input id="q" type="search" value="${esc(view.q)}" placeholder="${esc(t('search'))}" aria-label="${esc(t('search'))}"></label>
    <div class="chips status-chips" role="group" aria-label="${esc(t('sort.status'))}">
      ${chip(view.status === 'all', 'data-status="all"', t('filter.status.all'), counts.all)}
      ${STATUSES.map(s => chip(view.status === s, `data-status="${s}"`, t('status.' + s), counts[s])).join('')}
      ${chip(view.favorite, 'data-fav', t('favorite'), favoriteCount(all, view))}
    </div>
    <label class="field sortsel">${icon('sort')}<span class="sr">${esc(t('sort'))}</span><select id="sort">${sortOptions}</select></label>
    <button type="button" class="rb" id="dir" title="${esc(t('sort.dir'))}" aria-label="${esc(t('sort.dir'))}">${view.dir > 0 ? '↑' : '↓'}</button>
    <button type="button" class="rb${clean ? ' on' : ''}" id="clean" title="${esc(t(clean ? 'lib.clean.off' : 'lib.clean.on'))}" aria-label="${esc(t('lib.clean'))}" aria-pressed="${clean}">${icon(clean ? 'eyeOff' : 'eye')}</button>
    <button type="button" class="btn filt-btn${filtersOpen ? ' on' : ''}" id="filt" aria-expanded="${filtersOpen}">${icon('filter')}${esc(t('filter.more'))}${extraFilters ? ` <small>${extraFilters}</small>` : ''}</button>
    <button type="button" class="btn primary" id="add">${icon('plus')}<span class="add-label">${esc(t('add'))}</span></button>
  </section>
  <section class="toolbar second${filtersOpen ? ' open' : ''}">
    ${familyChips}
    <div class="chips pick-chips" role="group" aria-label="${esc(t('pick.title'))}">
      ${PICKS.map(k => { const on = (view.pick === 'taste' ? 'likeScore' : view.pick) === k; return `<button type="button" class="chip${on ? ' on' : ''}" data-pick="${k}" aria-pressed="${on}" title="${esc(t('pick.' + k + '.hint'))}">${esc(t('pick.' + k))} <small>${pickN[k]}</small></button>`; }).join('')}
    </div>
    ${tasteTuner(view)}
    <label class="field">${icon('star')}<select id="minrev" data-clear="${esc(t('filter.clear'))}" aria-label="${esc(t('filter.review'))}">
      <option value="0">${esc(t('filter.review.any'))}</option>
      ${MIN_REVIEWS.map(n => `<option value="${n}"${view.minReview === n ? ' selected' : ''}>${esc(n > 0 ? t('filter.review.min', { n }) : t('filter.review.below', { n: -n - 1 }))}</option>`).join('')}
    </select></label>
    <details class="dd ranges-dd"><summary class="field${nRanges ? ' on' : ''}">${esc(t('range.title'))}${nRanges ? ` <small>${nRanges}</small>` : ''}</summary>
      <div class="pop ranges">
        ${Object.entries(RANGES).map(([k, r]) => `<div class="range-row"><span>${esc(t('range.' + k))}</span>
          <input class="inp" type="number" inputmode="decimal" data-range="${k}" data-end="0" min="${r.min}" step="${r.step}" placeholder="${esc(t('range.from'))}" value="${ranges[k]?.[0] ?? ''}" aria-label="${esc(t('range.' + k) + ' ' + t('range.from'))}">
          <span class="muted">–</span>
          <input class="inp" type="number" inputmode="decimal" data-range="${k}" data-end="1" min="${r.min}" step="${r.step}" placeholder="${esc(t('range.to'))}" value="${ranges[k]?.[1] ?? ''}" aria-label="${esc(t('range.' + k) + ' ' + t('range.to'))}"></div>`).join('')}
        <p class="small muted">${esc(t('range.hint'))}</p>
      </div>
    </details>
    <div class="chips" role="group" aria-label="${esc(t('filter.marks'))}">
      ${MARKS.filter(m => !UA_MARKS.includes(m) || view.marks.includes(m)).map(m => chip(view.marks.includes(m), `data-mark="${m}"`, t('mark.' + m))).join('')}
    </div>
    <label class="field"><span class="ua-flag" aria-hidden="true">UA</span><select id="ua" data-clear="${esc(t('filter.clear'))}" aria-label="${esc(t('filter.ua'))}">
      <option value="all">${esc(t('filter.ua.all'))}</option>
      ${UA_KEYS.map(k => `<option value="${k}"${view.ua === k ? ' selected' : ''}>${esc(t('ua.' + k))}</option>`).join('')}
    </select></label>
    <label class="field">${icon('deck')}<select id="deck" data-clear="${esc(t('filter.clear'))}" aria-label="${esc(t('filter.deck'))}">
      <option value="all">${esc(t('filter.deck.any'))}</option>
      ${[...DECK_KEYS].reverse().map(k => `<option value="${k}"${view.deck === k ? ' selected' : ''}>${esc(t('deck.cat.' + k))}</option>`).join('')}
    </select></label>
    <details class="dd genres-dd"><summary class="field">${esc(view.genres.length ? `${t('filter.genres')}: ${view.genres.map(genreName).join(', ')}` : t('filter.genres.any'))}</summary>
      <div class="pop genre-pop">${genreGroups().map(gr => `<div class="genre-group"><span class="genre-group-name">${esc(genreGroupName(gr.id))}</span>
        <div class="chips wrapchips">${gr.keys.map(g => chip(view.genres.includes(g), `data-genre="${g}"`, genreName(g))).join('')}</div></div>`).join('')}</div>
    </details>
    ${isFiltered(view) && !active ? `<button type="button" class="linkbtn" id="reset">${esc(t('lib.reset'))}</button>` : ''}
    ${canSave ? `<button type="button" class="btn sm" id="col-save">${esc(t('col.save'))}</button>
      <form class="colform" id="col-form" hidden><input class="inp" id="col-name" maxlength="60" placeholder="${esc(t('col.name.ph'))}" aria-label="${esc(t('col.name'))}"><button class="btn sm primary" type="submit">${esc(t('col.create'))}</button><button class="btn sm ghost" type="button" id="col-cancel">${esc(t('cancel'))}</button></form>` : ''}
  </section>
  <p class="count">${esc(t('lib.count', { n: games.length }))}</p>
  ${games.length ? `<div class="grid${clean ? ' clean' : ''}">${games.map((e, i) => card(e, stores, why(e, i))).join('')}</div>${moreButton(all, view, games.length)}`
    : all.length ? `<div class="empty"><p>${esc(t('lib.nothing'))}</p></div>` : welcome()}`;

  const wform = root.querySelector('#w-form');
  if (wform) wform.onsubmit = e => {
    e.preventDefault();
    const v = root.querySelector('#w-profile').value.trim();
    if (!v) { root.querySelector('#w-profile').focus(); return; }
    store.setSetting('steamProfile', v);
    syncNow();
  };
  const q = root.querySelector('#q');
  q.oninput = () => { store.settings.view.q = q.value; rerenderGrid(root); store.setSetting('view', store.settings.view); };
  root.querySelectorAll('[data-status]').forEach(b => { b.onclick = () => store.setView({ status: b.dataset.status }); });
  root.querySelectorAll('[data-shelf]').forEach(b => { b.onclick = () => store.setView({ shelves: toggleShelf(view, b.dataset.shelf) }); });
  root.querySelector('[data-fav]').onclick = () => store.setView({ favorite: !view.favorite });
  root.querySelectorAll('[data-mark]').forEach(b => {
    b.onclick = () => store.setView({ marks: toggle(view.marks, b.dataset.mark) });
  });
  root.querySelectorAll('[data-genre]').forEach(b => {
    b.onclick = () => { store.setView({ genres: toggle(view.genres, b.dataset.genre) }); root.querySelector('.genres-dd')?.setAttribute('open', ''); };
  });
  root.querySelector('#sort').onchange = e => {
    const s = SORTS.find(x => x.id === e.target.value);
    store.setView({ sort: s.id, dir: s.defaultDir });
  };
  root.querySelector('#filt').onclick = () => { filtersOpen = !filtersOpen; renderLibrary(root); };
  // Clean covers: hides every badge on the covers (score and title stay). Per device.
  root.querySelector('#clean').onclick = () => { store.setSetting('cleanCovers', !clean); renderLibrary(root); };
  root.querySelector('#dir').onclick = () => store.setView({ dir: -view.dir });
  root.querySelector('#deck').onchange = e => store.setView({ deck: e.target.value });
  root.querySelectorAll('[data-range]').forEach(inp => {
    inp.onchange = () => {
      const next = {};
      root.querySelectorAll('[data-range]').forEach(i => { (next[i.dataset.range] ||= [null, null])[Number(i.dataset.end)] = i.value === '' ? null : Number(i.value); });
      store.setView({ ranges: sanitizeRanges(next) });
      root.querySelector('.ranges-dd')?.setAttribute('open', '');
    };
  });
  bindTasteTuner(root);
  const more = root.querySelector('#pick-more');
  if (more) more.onclick = () => store.setView({ pickMore: (Number(view.pickMore) | 0) + 1 });
  root.querySelector('#minrev').onchange = e => store.setView({ minReview: Number(e.target.value) || 0 });
  root.querySelectorAll('[data-pick]').forEach(b => {
    // "Like my favourites" reads best closest-first.
    const on = (view.pick === 'taste' ? 'likeScore' : view.pick) === b.dataset.pick;
    b.onclick = () => store.setView(on ? { pick: 'all', pickMore: 0 } : { pickMore: 0, pick: b.dataset.pick, ...(b.dataset.pick.startsWith('like') ? { sort: 'match', dir: -1 } : {}) });
  });
  root.querySelector('#ua').onchange = e => store.setView({ ua: e.target.value });
  const reset = root.querySelector('#reset');
  const colClose = root.querySelector('#col-close');
  if (colClose) colClose.onclick = () => store.setView({ ...DEFAULT_VIEW, shelves: [...DEFAULT_SHELVES], sort: view.sort, dir: view.dir });
  const colSave = root.querySelector('#col-save');
  if (colSave) {
    const form = root.querySelector('#col-form');
    colSave.onclick = () => { colSave.hidden = true; form.hidden = false; form.querySelector('input').focus(); };
    root.querySelector('#col-cancel').onclick = () => { colSave.hidden = false; form.hidden = true; };
    form.onsubmit = e => {
      e.preventDefault();
      const name = form.querySelector('input').value.trim();
      if (!name) return;
      store.setCollections([...store.settings.collections, { id: newCollectionId(), name, view: collectionView(store.settings.view) }]);
      toast(t('col.saved', { name }));
    };
  }
  if (reset) reset.onclick = () => store.setView({ ...DEFAULT_VIEW, shelves: viewShelves(view), sort: view.sort, dir: view.dir });
  for (const id of ['#add', '#add2']) { const b = root.querySelector(id); if (b) b.onclick = () => openGame(null); }
  bindTiles(root);
}

// "Show more" under a pick: the next fifth of the closest games (taste picks) or looser
// review thresholds (gems, masterpieces), while it adds any.
function moreButton(all, view, n) {
  const max = pickMoreMax(view.pick);
  const step = Number(view.pickMore) | 0;
  if (!max || step >= max || visibleGames(all, { ...view, pickMore: max }).length <= n) return '';
  return `<div class="more-row"><button type="button" class="btn" id="pick-more">${esc(t('pick.more'))}</button></div>`;
}

// Typing in search redraws only the grid, so the input keeps focus.
function rerenderGrid(root) {
  const view = store.settings.view;
  const all = store.list();
  const games = visibleGames(all, view);
  const why = pickWhy(all, view);
  const grid = root.querySelector('.grid');
  if (!grid || !games.length) {
    // Switching between the grid and the empty state: full redraw, keep the caret.
    renderLibrary(root);
    const q = root.querySelector('#q');
    q.focus();
    q.setSelectionRange(q.value.length, q.value.length);
    return;
  }
  root.querySelector('.count').textContent = t('lib.count', { n: games.length });
  grid.innerHTML = games.map((e, i) => card(e, showStoreBadges(view), why(e, i))).join('');
  bindTiles(root);
}
const bindTiles = root => root.querySelectorAll('[data-open]').forEach(b => { b.onclick = () => openGame(b.dataset.open); });
const toggle = (list, x) => (list.includes(x) ? list.filter(y => y !== x) : [...list, x]);
