// Library screen: toolbar (search, status, filters, sort) and the cover grid.
import { chip, frow } from './fpanel.js';
import { t, genreName, genreGroupName, getLang } from './i18n.js';
import { isEpicExclusive } from './epic.js';
import { CRITERIA, DEAL_CRITERIA, sanitizeTasteOff } from './taste.js';
import { genreGroups, entryGenres } from './genres.js';
import { STATUSES, MARKS, SHELVES, DEFAULT_SHELVES, GENRES } from './schema.js';
import { esc, fmtScore, fmtHours, coverUrls, hasMark, uaFileId } from './logic.js';
import { SORTS, visibleGames, pickReason, tasteContext, statusCounts, favoriteCount, PICKS, TASTE_BASES, isTastePick, pickMoreMax, MIN_REVIEWS, RANGES, sanitizeRanges, shelfCounts, viewShelves, toggleShelf, entryShelves, showStoreBadges, isFiltered, DEFAULT_VIEW, deckKey, OPTION_GROUPS, ADDED_DAYS, normalizeView, optionCounts } from './filters.js';
import { icon, coverImg, toast } from './ui.js';
import { store } from './store.js';
import { openGame } from './panel.js';
import { collectionView, newCollectionId } from './lists.js';
import { syncNow, syncState, proxyReady } from './steam.js';
import { viewToQuery, queryToView } from './viewurl.js';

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
const markBadges = e => MARKS.filter(m => m !== 'deckLiked' && hasMark(e, m)).map(m => (m === 'uaFanTranslation'
  ? `<span class="badge mark-uaFanTranslation${e.uaFanTranslation ? ' ok' : ''}" title="${esc(markTitle(e, m))}">UA</span>`
  : `<span class="badge mark-${m}" title="${esc(markTitle(e, m))}">${esc(t(`mark.${m}.short`))}</span>`)).join('');

// Colour of the Steam review badge, like Steam's own: blue / yellow / red.
export const reviewTone = p => (p >= 70 ? 'good' : p >= 40 ? 'mixed' : 'bad');

// Which store a game is from (Steam, Epic or both), when both are shown.
const storeBadges = e => entryShelves(e).filter(x => x === 'steam' || x === 'epic')
  .map(x => `<span class="badge store st-${x}" title="${esc(t('source.' + x))}">${esc(t('shelf.badge.' + x))}</span>`).join('');

// One line under the title: Steam reviews, hours, Steam Deck, family / Epic-only.
function tileMeta(e) {
  const parts = [];
  if (e.steam?.reviewPercent) parts.push(`<span class="rv-${reviewTone(e.steam.reviewPercent)}" title="${esc(t('review.' + e.steam.reviewScore))}">${e.steam.reviewPercent}%</span>`);
  else if (isEpicExclusive(e)) parts.push(`<span class="rv-epic" title="${esc(t('epic.exclusive.hint'))}">${esc(t('epic.exclusive'))}</span>`);
  const hours = fmtHours(e.playtimeMinutes);
  if (hours) parts.push(`<span>${esc(hours)} ${esc(t('h'))}</span>`);
  const k = deckKey(e);
  if (k !== 'unknown' || hasMark(e, 'deckLiked')) {
    parts.push(`<span class="mdeck dk-${k}" title="${esc('Steam Deck: ' + t('deck.cat.' + k) + (hasMark(e, 'deckLiked') ? ' · ' + t('mark.deckLiked') : ''))}">${icon('deck')}${k === 'verified' ? '✓' : ''}${hasMark(e, 'deckLiked') ? '<b class="mlike">♥</b>' : ''}</span>`);
  }
  if (e.family) parts.push(`<span class="mfam" title="${esc(t('family.badge.title'))}">${icon('family')}</span>`);
  return parts.length ? `<span class="tile-meta">${parts.join('<i aria-hidden="true">·</i>')}</span>` : '';
}

// Cover: my score on the left; on the right only what matters at a glance
// (stores when both are shown, favourite, Russian developers, Ukrainian).
// The status is the coloured strip at the bottom of the cover.
export function card(e, stores = false, why = null) {
  return `<button class="tile" type="button" data-open="${esc(e.id)}"${why ? ` title="${esc(why.full)}"` : ''}>
    <div class="cover">${coverImg(coverUrls(e), e.title)}
      ${e.score ? `<span class="score">${icon('star')}${esc(fmtScore(e.score))}</span>` : ''}
      <span class="badges">${stores ? storeBadges(e) : ''}${e.favorite ? `<span class="badge fav" title="${esc(t('favorite'))}">${icon('bookmark')}</span>` : ''}${store.isRuDev(e.steamAppId, e) ? `<span class="badge ru" title="${esc(t('ru.title'))}">RU</span>` : ''}${markBadges(e)}</span>
      ${STATUSES.includes(e.status) ? `<i class="sstrip st-${e.status}" title="${esc(t('status.' + e.status))}"></i>` : ''}
    </div>
    <span class="tile-name">${esc(e.title)}</span>
    ${tileMeta(e)}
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
      full.push(...partLines(r.parts, pick === 'likeFav' ? 'likeFav' : pick === 'likeAny' ? 'like' : 'likeScore'));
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
  if (!deals && !TASTE_BASES.includes(pick) && view.sort !== 'match') return '';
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

// chip() comes from fpanel.js (shared with Recommendations and Deals).

// The filter panel: a side panel on computers, a sheet from below on phones.
// Kept open across redraws (every filter applies at once); its scroll survives them.
let panelOpen = false;
// "New collection" on the Collections tab opens the library with the filter panel.
export function openFiltersNext() { panelOpen = true; }
let keysBound = false;

// Views from before the panel carry the old Deck / UA menus and marks: the panel
// works on the normalized view and writes the new keys back.
const legacyFree = nv => ({ deck: 'all', ua: 'all', marks: nv.marks, decks: nv.decks, uas: nv.uas });
const GROUP_SHORT = { scores: 'opt.scores.tag', hours: 'opt.hours.tag', decks: 'opt.decks.tag', uas: 'opt.uas.tag', years: 'opt.years.tag', pop: 'opt.pop.tag' };
const reviewLabel = n => (n > 0 ? t('opt.review.min', { n }) : t('opt.review.below', { n: -n - 1 }));
const fmtRange = ([a, b]) => (a !== null && b !== null ? `${a}–${b}` : a !== null ? `≥ ${a}` : `≤ ${b}`);

// Every active filter as a removable chip: { label, patch } (patch turns it off).
export function activeFilters(nv) {
  const out = [];
  const pick = nv.pick === 'taste' ? 'likeScore' : nv.pick;
  if (PICKS.includes(pick)) out.push({ label: `${t('grp.hints')}: ${t(isTastePick(pick) ? 'pick.taste.chip' : 'pick.' + pick)}`, patch: { pick: 'all', pickMore: 0 } });
  const shelves = viewShelves(nv);
  if (shelves.join() !== DEFAULT_SHELVES.join()) out.push({ label: `${t('opt.shelves')}: ${shelves.map(x => t('shelf.' + x).replace(/^\+\s*/, '')).join(', ')}`, patch: { shelves: [...DEFAULT_SHELVES] } });
  if (nv.both) out.push({ label: t('opt.both'), patch: { both: false } });
  for (const g of Object.keys(OPTION_GROUPS)) {
    for (const k of nv[g]) out.push({ label: `${t(GROUP_SHORT[g])}: ${t(`opt.${g}.${k}`)}`, patch: { [g]: nv[g].filter(x => x !== k) } });
  }
  if (ADDED_DAYS.includes(nv.added)) out.push({ label: `${t('opt.added')}: ${t('opt.added.' + nv.added)}`, patch: { added: 0 } });
  if (MIN_REVIEWS.includes(nv.minReview)) out.push({ label: `${t('filter.review')}: ${reviewLabel(nv.minReview)}`, patch: { minReview: 0 } });
  for (const g of nv.genres) out.push({ label: genreName(g), patch: { genres: nv.genres.filter(x => x !== g) } });
  const ranges = sanitizeRanges(nv.ranges);
  for (const [k, r] of Object.entries(ranges)) {
    const next = { ...ranges }; delete next[k];
    out.push({ label: `${t('range.' + k)} ${fmtRange(r)}`, patch: { ranges: next } });
  }
  for (const m of nv.marks) out.push({ label: t('mark.' + m), patch: { marks: nv.marks.filter(x => x !== m) } });
  if (nv.source !== 'all') out.push({ label: t('source.' + nv.source), patch: { source: 'all' } });
  return out;
}

// Short text for a saved view (the "Collections" cards).
export function viewLabels(view) {
  const nv = normalizeView(view);
  const parts = [];
  if (nv.q) parts.push(`«${nv.q}»`);
  if (nv.status && nv.status !== 'all') parts.push(t('status.' + nv.status));
  if (nv.favorite) parts.push(t('favorite'));
  parts.push(...activeFilters(nv).map(f => f.label));
  return parts;
}
export const describeView = view => viewLabels(view).join(' · ') || t('col.all');

// Genres most common among the games on the shown shelves (first row of the genre filter).
function topGenres(all, view, n = 8) {
  const shelves = viewShelves(view);
  const counts = new Map();
  for (const e of all) {
    if (e.deleted || !entryShelves(e).some(x => shelves.includes(x))) continue;
    for (const g of entryGenres(e)) counts.set(g, (counts.get(g) || 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, n).map(([g]) => g);
}

// Store switches with counts: in the toolbar menu and in the panel.
function shelfChips(all, nv, shelfN, both) {
  const present = shelfCounts(all, { shelves: SHELVES });
  const used = ['steam', 'family', 'epic', 'other'].filter(x => present[x]);
  if (used.length < 2) return '';
  const shown = viewShelves(nv);
  return used.map(x => chip(shown.includes(x), `data-shelf="${x}"${shelfSynced(x)}`, t('shelf.' + x), shelfN[x])).join('')
    + (present.epic && present.steam ? chip(nv.both, 'data-both', t('opt.both'), both) : '');
}

const row = frow;
const group = (n, key, body) => `<section class="fgroup"><h3><span>${n}</span> · ${esc(t(key))}</h3>${body}</section>`;

function filterPanel(all, nv, shown, extra) {
  const cnt = optionCounts(all, nv);
  const shelfN = shelfCounts(all, nv);
  const pick = nv.pick === 'taste' ? 'likeScore' : nv.pick;
  const taste = isTastePick(pick);
  const basis = taste ? pick : 'likeAny';
  const pickN = k => visibleGames(all, { ...nv, pick: k, pickMore: k === pick ? nv.pickMore : 0, sort: 'title' }).length;
  const opts = g => Object.keys(OPTION_GROUPS[g]).map(k => chip(nv[g].includes(k), `data-opt="${g}" data-key="${k}"`, t(`opt.${g}.${k}`), cnt[g][k])).join('');
  const top = topGenres(all, nv);
  const genreChips = [...new Set([...top, ...nv.genres])].map(g => chip(nv.genres.includes(g), `data-genre="${g}"`, genreName(g))).join('');
  const ranges = sanitizeRanges(nv.ranges);
  const nRanges = Object.keys(ranges).length;
  const sets = store.settings.collections.filter(c => !c.ids);
  const active = sets.find(c => !c.ids && sameView(c.view, nv));
  const canSave = !active && isFiltered(nv);
  return `<div class="fscrim" data-fclose></div>
  <aside class="fpanel" id="fpanel" role="dialog" aria-modal="false" aria-labelledby="fpanel-h">
    <div class="fhead"><h2 id="fpanel-h">${esc(t('lib.filters.title'))}</h2>
      ${isFiltered({ ...nv, q: '', status: 'all', favorite: false }) ? `<button type="button" class="linkbtn" data-freset>${esc(t('lib.filters.resetAll'))}</button>` : ''}
      <button type="button" class="rb ghost" data-fclose aria-label="${esc(t('lib.filters.close'))}" title="${esc(t('lib.filters.close'))}">${icon('close')}</button></div>
    <div class="fbody">
      ${sets.length || canSave ? `<div class="frow"><span class="frow-label">${esc(t('lib.filters.sets'))}</span><div class="chips">
        ${sets.map(c => chip(active?.id === c.id, `data-set="${esc(c.id)}"`, c.name)).join('')}
        ${canSave ? `<button type="button" class="chip ghost" id="col-save">${esc(t('lib.filters.saveSet'))}</button>` : ''}
      </div>
      ${canSave ? `<form class="colform" id="col-form" hidden><input class="inp" id="col-name" maxlength="60" placeholder="${esc(t('col.name.ph'))}" aria-label="${esc(t('col.name'))}"><button class="btn sm primary" type="submit">${esc(t('col.create'))}</button><button class="btn sm ghost" type="button" id="col-cancel">${esc(t('cancel'))}</button></form>` : ''}</div>` : ''}
      ${group(1, 'grp.hints', `<div class="chips">
          ${chip(taste, `data-pick="${basis}"`, t('pick.taste.chip'), pickN(basis))}
          ${chip(pick === 'gems', 'data-pick="gems"', t('pick.gems'), pickN('gems'))}
          ${chip(pick === 'acclaimed', 'data-pick="acclaimed"', t('pick.acclaimed'), pickN('acclaimed'))}
        </div>
        ${taste ? row(t('pick.basis'), TASTE_BASES.map(k => chip(pick === k, `data-pick="${k}" data-basis`, t('pick.basis.' + k))).join('')) + tasteTuner(nv) : ''}`)}
      ${group(2, 'grp.mine', row(t('opt.scores'), opts('scores')) + row(t('opt.hours'), opts('hours'))
        + row(t('opt.added'), ADDED_DAYS.map(d => chip(nv.added === d, `data-added="${d}"`, t('opt.added.' + d), cnt.added[d])).join('')))}
      ${group(3, 'grp.where', row(t('opt.shelves'), shelfChips(all, nv, shelfN, cnt.both)) + row(t('opt.decks'), opts('decks')) + row(t('opt.uas'), opts('uas')))}
      ${group(4, 'grp.game', `${row(t('opt.genres'), genreChips)}
        <details class="fmore"><summary>${esc(t('opt.genres.all', { n: GENRES.length }))}</summary>
          ${genreGroups().map(gr => `<div class="genre-group"><span class="genre-group-name">${esc(genreGroupName(gr.id))}</span>
          <div class="chips">${gr.keys.map(g => chip(nv.genres.includes(g), `data-genre="${g}"`, genreName(g))).join('')}</div></div>`).join('')}
          <p class="small muted">${esc(t('opt.genres.hint'))}</p></details>
        ${row(t('opt.years'), opts('years'))}
        <div class="yrange"><span>${esc(t('opt.years.range'))}</span>
          <input class="inp" type="number" inputmode="numeric" data-range="year" data-end="0" min="1970" max="2100" step="1" placeholder="${esc(t('range.from'))}" value="${ranges.year?.[0] ?? ''}" aria-label="${esc(t('range.year') + ' ' + t('range.from'))}">
          <span class="muted">–</span>
          <input class="inp" type="number" inputmode="numeric" data-range="year" data-end="1" min="1970" max="2100" step="1" placeholder="${esc(t('range.to'))}" value="${ranges.year?.[1] ?? ''}" aria-label="${esc(t('range.year') + ' ' + t('range.to'))}"></div>
        ${row(t('filter.review'), MIN_REVIEWS.map(n => chip(nv.minReview === n, `data-minrev="${n}"`, reviewLabel(n), cnt.minReview[n])).join(''))}
        ${row(t('opt.pop'), opts('pop'))}`)}
      <details class="fmore"${nRanges ? ' open' : ''}><summary>${esc(t('range.custom'))}${nRanges ? ` <small>${nRanges}</small>` : ''}</summary>
        <div class="ranges">
        ${Object.entries(RANGES).filter(([k]) => k !== 'year').map(([k, r]) => `<div class="range-row"><span>${esc(t('range.' + k))}</span>
          <input class="inp" type="number" inputmode="decimal" data-range="${k}" data-end="0" min="${r.min}" step="${r.step}" placeholder="${esc(t('range.from'))}" value="${ranges[k]?.[0] ?? ''}" aria-label="${esc(t('range.' + k) + ' ' + t('range.from'))}">
          <span class="muted">–</span>
          <input class="inp" type="number" inputmode="decimal" data-range="${k}" data-end="1" min="${r.min}" step="${r.step}" placeholder="${esc(t('range.to'))}" value="${ranges[k]?.[1] ?? ''}" aria-label="${esc(t('range.' + k) + ' ' + t('range.to'))}"></div>`).join('')}
        <p class="small muted">${esc(t('range.hint'))}</p></div>
      </details>
    </div>
    <div class="ffoot"><button type="button" class="btn primary" data-fclose>${esc(t('lib.filters.show', { n: shown }))}</button></div>
  </aside>`;
}

export function renderLibrary(root) {
  if (libMode() === 'overview' && store.list().length) { renderOverview(root); return; }
  const view = store.settings.view;
  const nv = normalizeView(view);
  const all = store.list();
  const counts = statusCounts(all, view);
  const games = visibleGames(all, view);
  const why = pickWhy(all, view);
  const stores = showStoreBadges(view);
  const sortOptions = SORTS.map(s => `<option value="${s.id}"${s.id === view.sort ? ' selected' : ''}>${esc(t('sort.' + s.id))}</option>`).join('');
  const active = store.settings.collections.find(c => !c.ids && sameView(c.view, view));
  const clean = store.settings.cleanCovers === true;
  const chipsOn = activeFilters(nv);
  const favN = favoriteCount(all, view);
  // Status tabs: empty statuses step aside (the chosen one stays).
  const tabs = [chip(view.status === 'all' && !view.favorite, 'data-status="all"', t('filter.status.all'), counts.all, 'stab'),
    ...STATUSES.filter(s => counts[s] || view.status === s).map(s => chip(view.status === s, `data-status="${s}"`, t('status.' + s), counts[s], 'stab st-' + s)),
    ...(favN || view.favorite ? [chip(view.favorite, 'data-fav', t('favorite'), favN, 'stab fav')] : [])].join('');
  const prevPanel = root.querySelector('.fbody');
  const keepScroll = prevPanel ? prevPanel.scrollTop : 0;
  root.innerHTML = `
  ${active ? `<div class="colbar"><b>${esc(t('col.active', { name: active.name }))}</b><button type="button" class="linkbtn" id="col-close">${esc(t('col.close'))}</button></div>` : ''}
  <section class="toolbar">
    ${all.length ? modeSwitch('all') : ''}
    <label class="field search">${icon('search')}<input id="q" type="search" value="${esc(view.q)}" placeholder="${esc(t('search'))}" aria-label="${esc(t('search'))}" aria-keyshortcuts="/"></label>
    <label class="field sortsel">${icon('sort')}<span class="sr">${esc(t('sort'))}</span><select id="sort">${sortOptions}</select></label>
    <button type="button" class="rb" id="dir" title="${esc(t('sort.dir'))}" aria-label="${esc(t('sort.dir'))}">${view.dir > 0 ? '↑' : '↓'}</button>
    <button type="button" title="${esc(t('lib.filters.key'))}" class="btn ftoggle${panelOpen || chipsOn.length ? ' on' : ''}" id="filt" aria-expanded="${panelOpen}" aria-controls="fpanel">${icon('filter')}<span>${esc(t('lib.filters.title'))}</span>${chipsOn.length ? ` <small>${chipsOn.length}</small>` : ''}</button>
    <button type="button" class="rb" id="copylink" title="${esc(t('lib.link'))}" aria-label="${esc(t('lib.link'))}">${icon('link')}</button>
    <button type="button" class="rb${clean ? ' on' : ''}" id="clean" title="${esc(t(clean ? 'lib.clean.off' : 'lib.clean.on'))}" aria-label="${esc(t('lib.clean'))}" aria-pressed="${clean}">${icon(clean ? 'eyeOff' : 'eye')}</button>
    <button type="button" class="btn primary" id="add">${icon('plus')}<span class="add-label">${esc(t('add'))}</span></button>
  </section>
  <div class="stabs" role="group" aria-label="${esc(t('sort.status'))}">${tabs}</div>
  ${chipsOn.length ? `<div class="activef" role="group" aria-label="${esc(t('lib.filters.active'))}">
    ${chipsOn.map((f, i) => `<button type="button" class="achip" data-unset="${i}" aria-label="${esc(t('lib.filters.remove', { name: f.label }))}">${esc(f.label)}<i aria-hidden="true">${icon('close')}</i></button>`).join('')}
    <button type="button" class="linkbtn" id="reset">${esc(t('lib.filters.resetAll'))}</button>
  </div>` : ''}
  <p class="count">${esc(t('lib.count', { n: games.length }))}</p>
  ${games.length ? `<div class="grid${clean ? ' clean' : ''}">${gridHtml(games, stores, why)}</div>${moreButton(all, view, games.length)}`
    : all.length ? `<div class="empty"><p>${esc(t('lib.nothing'))}</p></div>` : welcome()}
  ${panelOpen && all.length ? filterPanel(all, nv, games.length) : ''}`;
  const fb = root.querySelector('.fbody');
  if (fb) fb.scrollTop = keepScroll;

  const wform = root.querySelector('#w-form');
  if (wform) wform.onsubmit = e => {
    e.preventDefault();
    const v = root.querySelector('#w-profile').value.trim();
    if (!v) { root.querySelector('#w-profile').focus(); return; }
    store.setSetting('steamProfile', v);
    syncNow();
  };
  // Every change from the panel writes the new keys (old Deck / UA menus folded in).
  const set = patch => store.setView({ ...legacyFree(nv), ...patch });
  const $ = s => root.querySelector(s);
  const q = $('#q');
  q.oninput = () => { store.settings.view.q = q.value; rerenderGrid(root); store.setSetting('view', store.settings.view); };
  root.querySelectorAll('[data-status]').forEach(b => { b.onclick = () => store.setView({ status: b.dataset.status, favorite: false }); });
  root.querySelector('[data-fav]')?.addEventListener('click', () => store.setView({ favorite: !view.favorite, status: 'all' }));
  $('#sort').onchange = e => {
    const s = SORTS.find(x => x.id === e.target.value);
    store.setView({ sort: s.id, dir: s.defaultDir });
  };
  $('#dir').onclick = () => store.setView({ dir: -view.dir });
  // Clean covers: hides every badge on the covers (score and title stay). Per device.
  $('#clean').onclick = () => { store.setSetting('cleanCovers', !clean); renderLibrary(root); };
  const openPanel = on => { panelOpen = on; renderLibrary(root); if (on) root.querySelector('.fpanel .fhead h2')?.focus?.(); else $('#filt')?.focus(); };
  $('#filt').onclick = () => openPanel(!panelOpen);
  root.querySelectorAll('[data-fclose]').forEach(b => { b.onclick = () => openPanel(false); });
  root.querySelectorAll('[data-unset]').forEach(b => { b.onclick = () => set(chipsOn[Number(b.dataset.unset)].patch); });
  const reset = () => store.setView({ ...DEFAULT_VIEW, shelves: [...DEFAULT_SHELVES], sort: view.sort, dir: view.dir, tasteOff: view.tasteOff, status: view.status, favorite: view.favorite, q: view.q });
  $('#reset')?.addEventListener('click', reset);
  root.querySelector('[data-freset]')?.addEventListener('click', reset);
  root.querySelectorAll('[data-shelf]').forEach(b => { b.onclick = () => set({ shelves: toggleShelf(view, b.dataset.shelf) }); });
  root.querySelector('[data-both]')?.addEventListener('click', () => set({ both: !nv.both }));
  root.querySelectorAll('[data-opt]').forEach(b => { b.onclick = () => set({ [b.dataset.opt]: toggle(nv[b.dataset.opt], b.dataset.key) }); });
  root.querySelectorAll('[data-added]').forEach(b => { b.onclick = () => set({ added: nv.added === Number(b.dataset.added) ? 0 : Number(b.dataset.added) }); });
  root.querySelectorAll('[data-minrev]').forEach(b => { b.onclick = () => set({ minReview: nv.minReview === Number(b.dataset.minrev) ? 0 : Number(b.dataset.minrev) }); });
  root.querySelectorAll('[data-genre]').forEach(b => {
    b.onclick = () => { const open = b.closest('details')?.open; set({ genres: toggle(nv.genres, b.dataset.genre) }); if (open) root.querySelector('.fgroup details.fmore')?.setAttribute('open', ''); };
  });
  root.querySelectorAll('[data-pick]').forEach(b => {
    const k = b.dataset.pick;
    const cur = view.pick === 'taste' ? 'likeScore' : view.pick;
    // The taste chip switches the taste pick off; a basis chip only changes the basis.
    const on = b.hasAttribute('data-basis') ? false : (isTastePick(k) ? isTastePick(cur) : cur === k);
    b.onclick = () => set(on ? { pick: 'all', pickMore: 0 } : { pickMore: 0, pick: k, ...(isTastePick(k) ? { sort: 'match', dir: -1 } : {}) });
  });
  root.querySelectorAll('[data-set]').forEach(b => {
    b.onclick = () => { const c = store.settings.collections.find(x => x.id === b.dataset.set); if (c) store.setView(collectionView(c.view)); };
  });
  root.querySelectorAll('[data-range]').forEach(inp => {
    inp.onchange = () => {
      const next = {};
      root.querySelectorAll('[data-range]').forEach(i => { (next[i.dataset.range] ||= [null, null])[Number(i.dataset.end)] = i.value === '' ? null : Number(i.value); });
      set({ ranges: sanitizeRanges(next) });
    };
  });
  bindTasteTuner(root);
  const more = $('#pick-more');
  if (more) more.onclick = () => store.setView({ pickMore: (Number(view.pickMore) | 0) + 1 });
  const colClose = $('#col-close');
  if (colClose) colClose.onclick = () => store.setView({ ...DEFAULT_VIEW, shelves: [...DEFAULT_SHELVES], sort: view.sort, dir: view.dir, tasteOff: view.tasteOff });
  const colSave = $('#col-save');
  if (colSave) {
    const form = $('#col-form');
    colSave.onclick = () => { colSave.hidden = true; form.hidden = false; form.querySelector('input').focus(); };
    $('#col-cancel').onclick = () => { colSave.hidden = false; form.hidden = true; };
    form.onsubmit = e => {
      e.preventDefault();
      const name = form.querySelector('input').value.trim();
      if (!name) return;
      store.setCollections([...store.settings.collections, { id: newCollectionId(), name, view: collectionView(store.settings.view) }]);
      toast(t('col.saved', { name }));
    };
  }
  for (const id of ['#add', '#add2']) { const b = $(id); if (b) b.onclick = () => openGame(null); }
  $('#copylink').onclick = () => {
    const done = () => toast(t('lib.link.copied'));
    if (navigator.clipboard) navigator.clipboard.writeText(location.href).then(done, () => toast(location.href));
    else toast(location.href);
  };
  syncAddress(view);
  bindModes(root);
  bindTiles(root);
  watchGrid(root, games, stores, why);
  // Esc closes the panel (only while the library is on screen and no game card is open).
  bindKeys();
}

// ---- Overview: the library as shelves of rows -----------------------------
// Each row is a ready view; "All ›" opens the full grid with that view.
// Rows follow the shown stores (shelves) and the taste settings; empty rows step aside.
const OVERVIEW_ROWS = [
  { id: 'playing', view: { status: 'playing', sort: 'lastPlayed', dir: -1 } },
  { id: 'next', view: { pick: 'likeAny', sort: 'match', dir: -1 } },
  { id: 'waiting', view: { status: 'planned', hours: ['never'], sort: 'added', dir: 1 } },
  { id: 'gems', view: { pick: 'gems', sort: 'review', dir: -1 } },
  { id: 'best', view: { scores: ['high'], sort: 'score', dir: -1 } },
];
const ROW_MAX = 12;
export const libMode = () => (store.settings.libMode === 'all' ? 'all' : 'overview');
const modeSwitch = mode => `<div class="modesw" role="group" aria-label="${esc(t('lib.mode'))}">
  <button type="button" data-mode="overview" aria-pressed="${mode === 'overview'}"${mode === 'overview' ? ' class="on"' : ''}>${esc(t('lib.mode.overview'))}</button>
  <button type="button" data-mode="all" aria-pressed="${mode === 'all'}"${mode === 'all' ? ' class="on"' : ''}>${esc(t('lib.mode.all'))}</button>
</div>`;
function bindModes(root) {
  root.querySelectorAll('[data-mode]').forEach(b => { b.onclick = () => { store.setSetting('libMode', b.dataset.mode); renderLibrary(root); window.scrollTo(0, 0); }; });
}

function renderOverview(root) {
  const view = store.settings.view;
  const all = store.list();
  const shelves = viewShelves(view);
  const base = { ...DEFAULT_VIEW, shelves, tasteOff: view.tasteOff };
  const own = visibleGames(all, { ...base, sort: 'title', dir: 1 });
  const scored = own.filter(e => e.score);
  const avg = scored.length ? scored.reduce((s, e) => s + e.score, 0) / scored.length : 0;
  const nf = n => Number(n).toLocaleString(getLang() === 'uk' ? 'uk-UA' : 'en-GB');
  const stat = (n, key, cls = '') => `<span class="ostat${cls ? ' ' + cls : ''}"><b>${esc(n)}</b> ${esc(t(key))}</span>`;
  const rows = OVERVIEW_ROWS.map(r => {
    const v = { ...base, ...r.view };
    const games = visibleGames(all, v);
    if (!games.length) return '';
    const why = pickWhy(all, v);
    return `<section class="orow">
      <div class="orow-head"><h2>${esc(t('ov.' + r.id))}</h2><span class="muted">${esc(t('ov.' + r.id + '.sub'))}</span>
        <button type="button" class="linkbtn" data-row="${r.id}">${esc(t('ov.all', { n: nf(games.length) }))}</button></div>
      <div class="orow-list">${games.slice(0, ROW_MAX).map((e, i) => card(e, showStoreBadges(v), why(e, i))).join('')}</div>
    </section>`;
  }).join('');
  root.innerHTML = `
  <section class="toolbar ovbar">
    ${modeSwitch('overview')}
    <label class="field search">${icon('search')}<input id="q" type="search" value="" placeholder="${esc(t('search'))}" aria-label="${esc(t('search'))}"></label>
    <button type="button" class="btn primary" id="add">${icon('plus')}<span class="add-label">${esc(t('add'))}</span></button>
  </section>
  <div class="ostats">
    ${stat(nf(own.length), 'ov.games')}
    ${stat(nf(own.filter(e => e.status === 'playing').length), 'ov.n.playing', 'st-playing')}
    ${stat(nf(own.filter(e => e.status === 'planned').length), 'ov.n.planned', 'st-planned')}
    ${stat(nf(own.filter(e => e.favorite).length), 'ov.favorites', 'fav')}
    ${avg ? stat(fmtScore(Math.round(avg * 10) / 10), 'ov.avg') : ''}
  </div>
  ${rows || `<div class="empty"><p>${esc(t('lib.nothing'))}</p></div>`}`;
  syncAddress(null);
  bindModes(root);
  bindKeys();
  // Typing a search opens the full list with it.
  const q = root.querySelector('#q');
  q.oninput = () => {
    store.setSetting('libMode', 'all');
    store.settings.view.q = q.value;
    store.setSetting('view', store.settings.view);
    renderLibrary(root);
    const n = root.querySelector('#q');
    n.focus(); n.setSelectionRange(n.value.length, n.value.length);
  };
  root.querySelector('#add').onclick = () => openGame(null);
  root.querySelectorAll('[data-row]').forEach(b => {
    b.onclick = () => {
      const r = OVERVIEW_ROWS.find(x => x.id === b.dataset.row);
      store.setSetting('libMode', 'all');
      store.setView({ ...DEFAULT_VIEW, shelves, tasteOff: view.tasteOff, ...r.view });
      window.scrollTo(0, 0);
    };
  });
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

// Big libraries (700+ games): the grid draws the first cards and adds the next
// ones as the page scrolls near its end, so opening the library stays quick.
const GRID_STEP = 120;
const gridHtml = (games, stores, why, from = 0, to = GRID_STEP) => games.slice(from, to).map((e, i) => card(e, stores, why(e, from + i))).join('');
let gridWatch = null;
function watchGrid(root, games, stores, why) {
  gridWatch?.disconnect();
  gridWatch = null;
  const grid = root.querySelector('.grid');
  if (!grid || games.length <= GRID_STEP || !('IntersectionObserver' in window)) {
    if (grid && games.length > GRID_STEP) { grid.insertAdjacentHTML('beforeend', gridHtml(games, stores, why, GRID_STEP, games.length)); bindTiles(root); }
    return;
  }
  let shown = GRID_STEP;
  const mark = document.createElement('div');
  mark.className = 'grid-end';
  grid.after(mark);
  gridWatch = new IntersectionObserver(seen => {
    if (!seen.some(x => x.isIntersecting)) return;
    grid.insertAdjacentHTML('beforeend', gridHtml(games, stores, why, shown, shown + GRID_STEP));
    shown += GRID_STEP;
    bindTiles(root);
    if (shown >= games.length) { gridWatch.disconnect(); mark.remove(); }
  }, { rootMargin: '1200px 0px' });
  gridWatch.observe(mark);
}

// The address follows the list: #?status=planned&decks=verified (nothing for the default).
// replaceState: no new history step for every click, and no hashchange redraw.
function syncAddress(view) {
  if (location.hash.replace(/^#\/?/, '').split('?')[0]) return;
  const q = view ? viewToQuery(view) : '';
  const next = q ? '#?' + q : (location.hash ? '#' : '');
  if (location.hash !== next && !(next === '#' && location.hash === '')) history.replaceState(null, '', location.pathname + location.search + next);
}
// A link with a view (#?…) opens the full list with it. → true when one was applied.
export function applyViewFromAddress() {
  const m = location.hash.match(/^#\/?\?(.*)$/);
  const v = m && queryToView(m[1]);
  if (!v) return false;
  store.setSetting('libMode', 'all');
  store.setView({ ...v, tasteOff: store.settings.view.tasteOff });
  return true;
}

// Keys on the library: / search, F filters, Esc closes the filter panel.
// Not while typing, and not over an open game card.
function bindKeys() {
  if (keysBound) return;
  keysBound = true;
  document.addEventListener('keydown', e => {
    const app = document.querySelector('#app');
    if (location.hash.replace(/^#\/?/, '').split('?')[0] || !app?.querySelector('.stabs, .ostats') || document.querySelector('#layer .panel') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape' && panelOpen) {
      panelOpen = false;
      renderLibrary(app);
      document.querySelector('#filt')?.focus();
      return;
    }
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
    if (e.key === '/') { e.preventDefault(); app.querySelector('#q')?.focus(); }
    else if (e.code === 'KeyF' && app.querySelector('#filt')) { e.preventDefault(); panelOpen = !panelOpen; renderLibrary(app); }
  });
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
  grid.innerHTML = gridHtml(games, showStoreBadges(view), why);
  syncAddress(view);
  bindTiles(root);
  watchGrid(root, games, showStoreBadges(view), why);
}
const bindTiles = root => root.querySelectorAll('[data-open]').forEach(b => { b.onclick = () => openGame(b.dataset.open); });
const toggle = (list, x) => (list.includes(x) ? list.filter(y => y !== x) : [...list, x]);
