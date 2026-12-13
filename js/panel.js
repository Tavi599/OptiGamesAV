// Game card: a side panel to add or edit one game. An existing game is saved
// on every change (nothing to lose by closing); a new one is saved by "Done".
import { t, genreName, genreGroupName, getLang } from './i18n.js';
import { genreGroups } from './genres.js';
import { STATUSES, MARKS, SOURCES, SCORE_MAX } from './schema.js';
import { epicStoreUrl } from './epic.js';
import { esc, fmtScore, toggleHalf, steamAppIdFrom, steamStoreUrl, LBK_CATALOG_URL, safeUrl, coverUrls, entryId, sanitize, uaFanMarked, uaFanPick } from './logic.js';
import { icon, openPanel, closePanel, coverImg, toast } from './ui.js';
import { store } from './store.js';
import { priorityPlace, priorityPatches } from './lists.js';
import { uaFiles, proxyReady } from './steam.js';
import { uaCheckPatch } from './steamsync.js';
import { deckKey } from './filters.js';
import { curatorUrl } from './ru.js';

const ruLink = d => (!store.isRuDev(d.steamAppId, d) && !(d.steamAppId && store.ruSources(d.steamAppId).length) && d.ruMark !== 'yes'
  ? `<button type="button" class="linkbtn ru-act" data-ru="yes">${esc(t('ru.markYes'))}</button>` : '');

// "Game by Russian developers": what the trusted curators say and the person's own word.
function ruBlock(d) {
  const sources = d.steamAppId ? store.ruSources(d.steamAppId) : [];
  const flagged = store.isRuDev(d.steamAppId, d);
  // Not flagged: only a red link at the very end of the card (ruLink).
  if (!flagged && !sources.length && d.ruMark !== 'yes') return '';
  const list = sources.map(s => `<li><a href="${esc(curatorUrl(s.curator.id))}" target="_blank" rel="noopener noreferrer">${esc(s.curator.name)}</a>${s.text ? ` <span class="muted">${esc(s.text)}</span>` : ''}</li>`).join('');
  return `<div class="ru-box${flagged ? ' on' : ''}">
    <b>${esc(t('ru.title'))}</b>
    ${d.ruMark === 'yes' ? `<p class="small">${esc(t('ru.byYou'))}</p>` : ''}
    ${d.ruMark === 'no' ? `<p class="small">${esc(t('ru.notRu'))}</p>` : ''}
    ${sources.length ? `<p class="small muted">${esc(t('ru.byCurators'))}</p><ul class="ua-list ru-list">${list}</ul>` : ''}
    <div class="row">
      ${flagged ? `<button type="button" class="btn sm ghost" data-ru="no">${esc(t('ru.markNo'))}</button>` : ''}
      ${!flagged ? `<button type="button" class="btn sm ghost" data-ru="yes">${esc(t('ru.markYes'))}</button>` : ''}
      ${d.ruMark ? `<button type="button" class="btn sm ghost" data-ru="">${esc(t('ru.reset'))}</button>` : ''}
    </div>
  </div>`;
}

// What Steam says about the game (read-only).
function steamInfo(e) {
  const st = e.steam;
  if (!st) return '';
  const lines = [];
  if (st.reviewCount) lines.push(esc(t('card.reviews', { label: t('review.' + st.reviewScore), percent: st.reviewPercent, count: st.reviewCount.toLocaleString(getLang() === 'uk' ? 'uk-UA' : 'en-US') })));
  const dk = deckKey(e);
  lines.push(`<span class="deckline dk-${dk}">${icon('deck')}Steam Deck: ${esc(t('deck.cat.' + dk))}</span>`);
  if (st.uaOfficial) lines.push(esc(t('mark.uaOfficial')) + (st.uaAudio ? ` · ${esc(t('card.uaAudio'))}` : ''));
  if (st.developers.length) lines.push(`${esc(t('card.developers'))}: ${esc(st.developers.join(', '))}`);
  return `<span class="lbl">${esc(t('card.steamInfo'))}</span><div class="steam-info">${lines.map(l => `<span>${l}</span>`).join('')}</div>`;
}

export function openGame(id) {
  const existing = id ? store.get(id) : null;
  if (id && !existing) return;
  // Draft: a plain copy the form edits; for a new game it starts empty.
  const draft = existing ? { ...existing } : {
    title: '', source: 'steam', steamAppId: null, status: 'planned', score: null, genres: [],
    deckLiked: false, uaOfficial: false, uaFanTranslation: false, uaFanTranslationUrl: '', coverUrl: '',
    playtimeMinutes: 0, note: '',
  };
  const panel = openPanel('<div class="panel-body"></div>');
  const body = panel.querySelector('.panel-body');

  // Only the changed fields are saved, so Steam data that sync or the
  // fan-translation check wrote while the card is open is kept.
  const commit = patch => {
    Object.assign(draft, patch);
    if (existing) store.save(existing.id, patch);
  };

  // Steam guides / Workshop items with a Ukrainian translation. Drawn into its own
  // box when the answer comes, so typing elsewhere in the card is not disturbed.
  const ua = { appId: 0, state: '', files: [] };
  function drawUa() {
    const box = body.querySelector('#ua-files');
    if (!box) return;
    if (ua.appId !== draft.steamAppId) {
      Object.assign(ua, { appId: draft.steamAppId, state: 'loading', files: [] });
      const asked = ua.appId;
      uaFiles(asked).then(files => {
        const cur = existing && store.get(existing.id);
        if (files && cur?.steam && cur.steamAppId === asked) {
          const m = uaCheckPatch(cur, files, Date.now());
          if (m.patch.steam.uaFan !== cur.steam.uaFan) store.applySteam({ meta: [m] });
        }
        if (ua.appId === asked) Object.assign(ua, { state: 'done', files: files || [] });
      },
        () => { if (ua.appId === asked) ua.state = 'error'; }).then(drawUa);
    }
    const head = `<span class="lbl">${esc(t('card.uaSteam'))}</span>`;
    const no = draft.uaNotFan || [];
    const kuli = (existing && store.get(existing.id)?.steam?.kuli) || null;
    const files = ua.files.filter(f => !no.includes(String(f.id)));
    // Several can be marked (different groups); each one is unmarked on its own.
    const useBtn = (id, url) => (uaFanMarked(draft, id, url)
      ? `<span class="muted small">· ${esc(t('card.uaSteam.used'))}</span> <button type="button" class="ua-btn ua-off" data-ua-off="${esc(id)}">${esc(t('card.uaSteam.unuse'))}</button>`
      : `<button type="button" class="ua-btn ua-yes" data-ua-on="${esc(id)}">${esc(t('card.uaSteam.use'))}</button>`);
    const notBtn = id => `<button type="button" class="ua-btn ua-no" data-ua-not="${esc(id)}">${esc(t('card.uaSteam.not'))}</button>`;
    const rows = [];
    if (kuli && !no.includes('kuli')) rows.push(`<li><b>KULI</b> <span>${esc(kuli.text)}</span>
        ${kuli.url ? `<a href="${esc(safeUrl(kuli.url))}" target="_blank" rel="noopener noreferrer">${esc(t('card.uaKuli.link'))}</a>` : ''}
        ${useBtn('kuli', safeUrl(kuli.url))} ${notBtn('kuli')}</li>`);
    if (ua.state === 'done') files.forEach(f => rows.push(`<li><a href="${esc(safeUrl(f.url))}" target="_blank" rel="noopener noreferrer">${esc(f.title)}</a>
        <span class="muted small">${esc(t(f.kind === 'guide' ? 'card.uaSteam.guide' : 'card.uaSteam.workshop'))}</span>
        ${useBtn(String(f.id), safeUrl(f.url))} ${notBtn(String(f.id))}</li>`));
    const hint = ua.state === 'loading' ? 'card.uaSteam.loading' : ua.state === 'error' ? 'card.uaSteam.error' : rows.length ? '' : 'card.uaSteam.none';
    box.innerHTML = head + (rows.length ? `<ul class="ua-list">${rows.join('')}</ul>` : '')
      + (hint ? `<p class="hint">${esc(t(hint))}</p>` : '')
      + (no.length ? `<button type="button" class="linkbtn" id="ua-undo">${esc(t('card.uaSteam.hidden', { n: no.length }))}</button>` : '');

    // The person's choice is saved to the game; the automatic mark is redone at once.
    const recheck = () => {
      const cur = existing && store.get(existing.id);
      if (cur?.steam && ua.state === 'done') store.applySteam({ meta: [uaCheckPatch(cur, ua.files, Date.now())] });
    };
    const urlOf = id => (id === 'kuli' ? safeUrl(kuli?.url) : safeUrl(ua.files.find(x => String(x.id) === id)?.url));
    box.querySelectorAll('[data-ua-on]').forEach(b => {
      b.onclick = () => { const id = b.dataset.uaOn; commit(uaFanPick(draft, id, urlOf(id), true)); render(); };
    });
    box.querySelectorAll('[data-ua-off]').forEach(b => {
      b.onclick = () => { const id = b.dataset.uaOff; commit(uaFanPick(draft, id, urlOf(id), false)); render(); };
    });
    box.querySelectorAll('[data-ua-not]').forEach(b => {
      b.onclick = () => {
        const id = b.dataset.uaNot;
        // Marked by hand from this very item: take that mark off too.
        const patch = { ...(uaFanMarked(draft, id, urlOf(id)) ? uaFanPick(draft, id, urlOf(id), false) : {}), uaNotFan: [...no, id] };
        commit(patch); recheck(); render();
      };
    });
    const undo = box.querySelector('#ua-undo');
    if (undo) undo.onclick = () => { commit({ uaNotFan: [] }); recheck(); render(); };
  }

  function render() {
    const whole = draft.score ? Math.floor(draft.score) : 0;
    const steamUrl = draft.steamAppId ? steamStoreUrl(draft.steamAppId) : '';
    body.innerHTML = `
      <div class="hero">
        <div class="hero-cover">${coverImg(coverUrls(draft), draft.title || t('card.new'))}</div>
        <div class="hero-text">
          <h2>${esc(draft.title || t('card.new'))}</h2>
          <p class="muted small">${esc(t('source.' + draft.source))}${draft.steamAppId ? ` · App ID ${draft.steamAppId}` : ''}</p>
          ${steamUrl ? `<a class="btn ghost sm" href="${esc(steamUrl)}" target="_blank" rel="noopener noreferrer">${icon('external')}${esc(t('card.openSteam'))}</a>` : ''}
          ${!steamUrl && draft.source === 'epic' && draft.title ? `<a class="btn ghost sm" href="${esc(safeUrl(epicStoreUrl(draft.title)))}" target="_blank" rel="noopener noreferrer">${icon('external')}${esc(t('card.openEpic'))}</a>` : ''}
        </div>
      </div>

      <label class="lbl" for="f-title">${esc(t('card.title'))}</label>
      <input class="inp" id="f-title" value="${esc(draft.title)}" placeholder="${esc(t('card.title.ph'))}" maxlength="200">

      <div class="row2">
        <div><span class="lbl">${esc(t('card.source'))}</span>
          <div class="seg">${SOURCES.map(s => `<button type="button" class="${draft.source === s ? 'on' : ''}" data-source="${s}">${esc(t('source.' + s))}</button>`).join('')}</div>
        </div>
      </div>
      ${draft.source === 'steam' || (draft.source === 'epic' && existing) ? `
        <label class="lbl" for="f-steam">${esc(t('card.steam'))}</label>
        <input class="inp" id="f-steam" value="${draft.steamAppId || ''}" placeholder="${esc(t('card.steam.ph'))}" inputmode="url" ${existing && existing.id.startsWith('steam:') ? 'readonly' : ''}>` : ''}
      <label class="lbl" for="f-cover">${esc(t('card.cover'))}</label>
      <input class="inp" id="f-cover" value="${esc(draft.coverUrl)}" placeholder="${esc(t('card.cover.ph'))}" inputmode="url">

      ${steamInfo(draft)}
      ${existing ? ruBlock(draft) : ''}

      <div class="row-btns">
        <button type="button" class="favbtn${draft.favorite ? ' on' : ''}" id="fav" aria-pressed="${draft.favorite}">${icon('bookmark')}${esc(t(draft.favorite ? 'card.favorite.on' : 'card.favorite.add'))}</button>
        ${existing && draft.steamAppId ? (() => { const on = store.isIgnored(draft.steamAppId); return `<button type="button" class="favbtn ign${on ? ' on' : ''}" id="ign" aria-pressed="${on}" title="${esc(t('ignore.hint'))}">${esc(t(on ? 'ignore.on' : 'ignore.add'))}</button>`; })() : ''}
        ${existing ? (() => { const n = priorityPlace(store.list(), existing.id); return `<button type="button" class="favbtn prio${n ? ' on' : ''}" id="prio" aria-pressed="${!!n}">${esc(n ? t('prio.in', { n }) : t('prio.add'))}</button>`; })() : ''}
      </div>

      <span class="lbl">${esc(t('card.status'))}</span>
      <div class="statuses">${STATUSES.map(s => `<button type="button" class="status${draft.status === s ? ' on' : ''}" data-status="${s}"><i class="dot st-${s}"></i>${esc(t('status.' + s))}</button>`).join('')}</div>
      ${draft.family ? `<p class="hint">${esc(t('family.card'))}</p>` : ''}
      ${draft.statusAuto ? `<p class="hint">${esc(t('card.statusAuto'))}</p>` : ''}

      <span class="lbl">${esc(t('card.score'))} <em class="score-word">${draft.score ? esc(t('score.' + whole)) : ''}</em></span>
      <div class="scores">
        ${Array.from({ length: SCORE_MAX }, (_, i) => i + 1).map(n => `<button type="button" class="sc${whole === n ? ' on' : ''}" data-score="${n}">${n}</button>`).join('')}
        <button type="button" class="sc half${draft.score && !Number.isInteger(draft.score) ? ' on' : ''}" data-half aria-label="${esc(t('card.score.half.aria'))}" ${!draft.score || draft.score >= SCORE_MAX ? 'disabled' : ''}>${esc(t('card.score.half'))}</button>
        ${draft.score ? `<span class="score-now">${esc(fmtScore(draft.score))}</span>` : ''}
      </div>

      <span class="lbl">${esc(t('card.marks'))}</span>
      <div class="chips wrapchips">${MARKS.map(m => `<button type="button" class="chip${draft[m] ? ' on' : ''}" data-mark="${m}" aria-pressed="${draft[m]}">${esc(t('mark.' + m))}</button>`).join('')}</div>
      ${draft.title ? `<a class="btn ghost sm lbk" id="f-lbk" href="${esc(LBK_CATALOG_URL)}" target="_blank" rel="noopener noreferrer">${icon('external')}${esc(t('card.findLbk'))}</a>` : ''}
      ${draft.steamAppId && proxyReady() ? `<div class="ua-files" id="ua-files" aria-live="polite"></div>` : ''}
      ${draft.uaFanTranslation ? `
        <label class="lbl" for="f-fan">${esc(t('card.fanUrl'))}</label>
        <input class="inp" id="f-fan" value="${esc(draft.uaFanTranslationUrl)}" placeholder="https://…" inputmode="url">` : ''}

      <span class="lbl">${esc(t('card.genres'))}</span>
      ${genreGroups().map(gr => `<div class="genre-group"><span class="genre-group-name">${esc(genreGroupName(gr.id))}</span>
        <div class="chips wrapchips">${gr.keys.map(g => `<button type="button" class="chip sm${draft.genres.includes(g) ? ' on' : ''}" data-genre="${g}" aria-pressed="${draft.genres.includes(g)}">${esc(genreName(g))}</button>`).join('')}</div></div>`).join('')}

      <label class="lbl" for="f-hours">${esc(t('card.hours'))}</label>
      <input class="inp short" id="f-hours" type="number" min="0" step="0.5" value="${draft.playtimeMinutes ? Math.round(draft.playtimeMinutes / 6) / 10 : ''}">

      <label class="lbl" for="f-note">${esc(t('card.note'))}</label>
      <textarea class="inp" id="f-note" placeholder="${esc(t('card.note.ph'))}" maxlength="4000">${esc(draft.note)}</textarea>
      ${existing ? ruLink(draft) : ''}

      <div class="panel-foot">
        ${existing ? `<button type="button" class="btn ghost danger" id="del">${icon('trash')}${esc(t('remove'))}</button>` : ''}
        <span class="grow"></span>
        <button type="button" class="btn primary" id="done">${esc(t('done'))}</button>
      </div>`;
    bind();
  }

  function bind() {
    const $ = s => body.querySelector(s);
    $('#f-title').onchange = e => { commit({ title: e.target.value }); render(); };
    $('#f-cover').onchange = e => { commit({ coverUrl: e.target.value }); render(); };
    const steam = $('#f-steam');
    if (steam && !steam.readOnly) steam.onchange = e => {
      const v = e.target.value.trim();
      const appId = steamAppIdFrom(v);
      if (v && !appId) { toast(t('card.steam.bad')); return; }
      // A different Steam game: its store data is fetched again.
      commit(appId === draft.steamAppId ? { steamAppId: appId } : { steamAppId: appId, steam: null, metaAt: 0, steamLookupAt: draft.steamLookupAt || Date.now() });
      render();
    };
    const lbk = $('#f-lbk');
    if (lbk) lbk.onclick = () => {
      // Copy the title so it can be pasted into the LBK catalog search; the link still opens.
      navigator.clipboard?.writeText(draft.title.trim()).then(() => toast(t('card.findLbk.copied')), () => {});
    };
    const fan = $('#f-fan');
    if (fan) fan.onchange = e => commit({ uaFanTranslationUrl: e.target.value });
    $('#f-hours').onchange = e => commit({ playtimeMinutes: Math.max(0, Math.round(Number(e.target.value || 0) * 60)) });
    $('#f-note').onchange = e => commit({ note: e.target.value });
    body.querySelectorAll('[data-source]').forEach(b => {
      b.onclick = () => {
        // A saved Steam entry keeps its id (steam:<appid>); its store can't change.
        if (existing && existing.id.startsWith('steam:')) return;
        commit({ source: b.dataset.source });
        render();
      };
    });
    // A status picked by hand is final: Steam sync stops changing it.
    body.querySelectorAll('[data-status]').forEach(b => { b.onclick = () => { commit({ status: b.dataset.status, statusAuto: false }); render(); }; });
    body.querySelectorAll('[data-score]').forEach(b => {
      b.onclick = () => {
        const n = Number(b.dataset.score);
        // Clicking the current whole score again clears it.
        commit({ score: draft.score && Math.floor(draft.score) === n ? null : n });
        render();
      };
    });
    $('[data-half]').onclick = () => { commit({ score: toggleHalf(draft.score) }); render(); };
    body.querySelector('#fav').onclick = () => { commit({ favorite: !draft.favorite }); render(); };
    const prio = $('#prio');
    if (prio) prio.onclick = () => {
      const inQueue = priorityPlace(store.list(), existing.id) > 0;
      store.saveMany(priorityPatches(store.list(), existing.id, inQueue ? 'remove' : 'add'));
      draft.priority = store.get(existing.id)?.priority || 0;
      render();
    };
    body.querySelectorAll('[data-ru]').forEach(b => { b.onclick = () => { commit({ ruMark: b.dataset.ru }); render(); }; });
    const ign = $('#ign');
    if (ign) ign.onclick = () => { store.setIgnored(draft.steamAppId, draft.title, !store.isIgnored(draft.steamAppId)); render(); };
    body.querySelectorAll('[data-mark]').forEach(b => {
      b.onclick = () => {
        const m = b.dataset.mark;
        // Turning the fan-translation mark off also unmarks every found item.
        commit(m === 'uaFanTranslation' && draft[m] ? { [m]: false, uaFanYes: [] } : { [m]: !draft[m] });
        render();
      };
    });
    body.querySelectorAll('[data-genre]').forEach(b => {
      b.onclick = () => {
        const g = b.dataset.genre;
        commit({ genres: draft.genres.includes(g) ? draft.genres.filter(x => x !== g) : [...draft.genres, g] });
        render();
      };
    });
    const del = $('#del');
    if (del) del.onclick = () => {
      const removed = store.remove(existing.id);
      closePanel();
      toast(t('removed', { title: removed.title }), { action: t('undo'), onAction: () => store.restore(removed) });
    };
    $('#done').onclick = () => {
      // Inputs commit on "change", which fires on blur; read them once more.
      for (const [sel, key] of [['#f-title', 'title'], ['#f-note', 'note'], ['#f-cover', 'coverUrl']]) {
        const el = $(sel); if (el) draft[key] = el.value;
      }
      if (!existing) {
        if (!draft.title.trim()) { toast(t('card.needTitle')); $('#f-title').focus(); return; }
        const steamEl = $('#f-steam');
        if (steamEl) draft.steamAppId = steamAppIdFrom(steamEl.value);
        if (draft.source === 'steam' && !draft.steamAppId) draft.source = 'other';
        const id = entryId(draft);
        if (store.get(id)) { toast(t('card.exists')); return; }
        if (!sanitize({ ...draft, id })) return;
        store.save(id, draft);
      } else {
        store.save(existing.id, { title: draft.title, note: draft.note, coverUrl: draft.coverUrl });
      }
      closePanel();
    };
    drawUa();
  }

  render();
  if (!existing) body.querySelector('#f-title').focus();
}
