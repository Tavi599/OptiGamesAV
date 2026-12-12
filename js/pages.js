// "Play next" (the priority queue), "Collections" and "Statistics" screens.
import { t, genreName, getLang } from './i18n.js';
import { esc, fmtHours, fmtScore, coverUrls } from './logic.js';
import { computeStats, statGames } from './stats.js';
import { playedIn } from './playlog.js';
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
  if (v.ua && v.ua !== 'all') parts.push(t('ua.' + v.ua));
  if (v.q) parts.push(`“${v.q}”`);
  return parts.length ? parts.join(', ') : t('col.all');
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
  <div class="sgrid">
    ${recentCard()}
    ${card(t('card.status'), s.byStatus.map(r => bar(t('status.' + r.key), r.count, maxOf(s.byStatus),
      r.minutes ? `${hours(r.minutes)} ${t('h')}` : '', { status: r.key }, `<i class="dot st-${r.key}"></i>`)).join(''))}
    ${card(t('stats.scores'), s.scored ? `<div class="scols">${s.scores.slice().reverse().map(r =>
      bar(String(r.key), r.count, maxOf(s.scores), '', null)).join('')}</div>` : none)}
    ${card(t('stats.topHours'), s.topHours.length ? `<ol class="slist">${s.topHours.map(e => gameRow(e, `${hours(e.playtimeMinutes)} ${t('h')}`)).join('')}</ol>` : none)}
    ${card(t('stats.topScore'), s.topScore.length ? `<ol class="slist">${s.topScore.map(e => gameRow(e, fmtScore(e.score))).join('')}</ol>` : none)}
    ${card(t('stats.genres'), genres.length ? genres.map(r => bar(genreName(r.key), r.count, maxOf(genres),
      r.avgScore === null ? '' : `★ ${fmtScore(r.avgScore) || r.avgScore}`, { genres: [r.key] })).join('') : none)}
    ${card(t('stats.marks'), '<div class="swide">' +  s.marks.map(r => bar(t('mark.' + r.key), r.count, s.total, '', r.key === 'uaOfficial' ? { ua: 'official' } : r.key === 'uaFanTranslation' ? { ua: 'fan' } : { marks: [r.key] })).join('')
      + `<h3>Steam Deck</h3>` + deckRows.map(([k, v]) => bar(cap(t('deck.' + v).replace(/^Steam Deck: /, '')), s.deck[k], s.total, '', null)).join('')
      + `<h3>${esc(t('stats.sources'))}</h3>` + s.sources.filter(r => r.count).map(r => bar(t('source.' + r.key), r.count, s.total, '', { source: r.key })).join('') + '</div>')}
  </div>`}`;

  // Widths through the CSSOM: the page's CSP forbids inline style attributes.
  root.querySelectorAll('[data-w]').forEach(i => { i.style.width = i.dataset.w + '%'; });
  root.querySelectorAll('[data-period]').forEach(b => { b.onclick = () => { statsPeriod = b.dataset.period; renderStats(root); }; });
  root.querySelectorAll('[data-fam]').forEach(b => { b.onclick = () => { statsFamily = b.dataset.fam === '1'; renderStats(root); }; });
  root.querySelectorAll('[data-open]').forEach(b => { b.onclick = () => openGame(b.dataset.open); });
  root.querySelectorAll('[data-go]').forEach(b => {
    b.onclick = () => {
      store.setView({ ...collectionView({}), family: withFamily ? 'with' : 'hide', ...JSON.parse(b.dataset.go) });
      location.hash = '';
    };
  });
}
