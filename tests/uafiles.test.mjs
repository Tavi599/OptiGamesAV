// Ukrainian fan translations from Steam guides and Workshop (proxy /uafiles).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { uaSearchUrls, parseUaFiles, UA_SEARCHES, UA_FILETYPES } from '../worker/steam-core.mjs';
import worker from '../worker/index.mjs';

const file = (id, title, extra = {}) => ({ result: 1, publishedfileid: String(id), title, consumer_appid: 620, file_type: 9, ...extra });

test('uaSearchUrls: a fixed number of QueryFiles searches for one game', () => {
  const urls = uaSearchUrls('k&y', 620);
  assert.equal(urls.length, UA_SEARCHES.length * UA_FILETYPES.length);
  for (const u of urls) {
    const url = new URL(u);
    assert.equal(url.pathname, '/IPublishedFileService/QueryFiles/v1/');
    assert.equal(url.searchParams.get('key'), 'k&y');
    assert.equal(url.searchParams.get('appid'), '620');
    assert.equal(url.searchParams.get('query_type'), '12');
  }
  assert.ok(urls.some(u => new URL(u).searchParams.get('search_text') === 'українізатор'));
});

test('parseUaFiles keeps Ukrainian ones, drops noise, other games and duplicates', () => {
  const a = { response: { publishedfiledetails: [
    file(1, 'Українізатор для Portal 2', { lifetime_subscriptions: 5 }),
    file(2, 'Best speedrun routes'),
    file(3, 'Ukrainian localization', { file_type: 0, lifetime_subscriptions: 50 }),
    file(4, 'Українська локалізація', { consumer_appid: 400 }),
    file(5, 'Text pack', { short_description: 'Повний українізатор тексту' }),
    file(6, 'Guard quality tips'),
    file(7, 'UA translation [v1.2]', { result: 9 }),
  ] } };
  const b = { response: { publishedfiledetails: [file(1, 'Українізатор для Portal 2'), { publishedfileid: 'x', title: 'UA' }] } };
  const out = parseUaFiles([a, null, b], 620);
  assert.deepEqual(out.map(f => f.id), ['3', '1', '5']);
  assert.equal(out[0].kind, 'workshop');
  assert.equal(out[1].kind, 'guide');
  assert.equal(out[1].url, 'https://steamcommunity.com/sharedfiles/filedetails/?id=1');
  assert.deepEqual(parseUaFiles([null, {}], 620), []);
});

test('GET /uafiles: constant subrequests, cached, 502 when Steam is down', async () => {
  const env = { STEAM_KEY: 'k', ALLOWED_ORIGINS: 'https://tavi599.github.io' };
  const store = new Map(); let calls = 0; let down = false;
  globalThis.caches = { default: {
    match: async r => (store.has(r.url) ? new Response(store.get(r.url)) : undefined),
    put: async (r, res) => { store.set(r.url, await res.text()); },
  } };
  globalThis.fetch = async url => {
    calls++;
    if (down) return new Response('no', { status: 500 });
    return Response.json({ response: { publishedfiledetails: [file(1, 'Українізатор')] } });
  };
  const get = q => worker.fetch(new Request('https://p.dev/uafiles' + q, { headers: { origin: 'https://tavi599.github.io' } }), env);
  let res = await get('?appid=620');
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).files.map(f => f.id), ['1']);
  assert.equal(calls, UA_SEARCHES.length * UA_FILETYPES.length);
  await get('?appid=620');
  assert.equal(calls, UA_SEARCHES.length * UA_FILETYPES.length);
  assert.equal((await get('?appid=abc')).status, 400);
  down = true;
  assert.equal((await get('?appid=7')).status, 502);
});

import { uaCheckQueue, uaCheckPatch, planSync, UA_CHECK_EVERY, UA_RULES_SINCE } from '../js/steamsync.js';
import { sanitize, hasMark } from '../js/logic.js';

const game = (appId, steam) => sanitize({ id: `steam:${appId}`, title: `G${appId}`, source: 'steam', steamAppId: appId, updated: 1, steam });
const URL1 = 'https://steamcommunity.com/sharedfiles/filedetails/?id=1';
const URL2 = 'https://steamcommunity.com/sharedfiles/filedetails/?id=2';

test('fan translation from Steam counts for the mark and its filter', () => {
  const found = game(10, { uaFan: URL1, uaFanAt: 5 });
  assert.equal(found.steam.uaFan, URL1);
  assert.ok(hasMark(found, 'uaFanTranslation'));
  assert.ok(!hasMark(game(11, { uaFan: '', uaFanAt: 5 }), 'uaFanTranslation'));
  assert.equal(game(12, { uaFan: 'https://evil.example/x' }).steam.uaFan, '');
  assert.equal(game(13, {}).steam.uaFan, undefined);
});

test('uaCheckQueue: never checked first, fresh checks skipped', () => {
  const now = UA_RULES_SINCE + 100 * UA_CHECK_EVERY;
  const list = [game(1, { uaFanAt: now - 1 }), game(2, { uaFanAt: now - 2 * UA_CHECK_EVERY }), game(3, {}),
    { id: 'other:x', title: 'X', source: 'other', updated: 1 }, { id: 'steam:4', deleted: true, updated: 1 }];
  assert.deepEqual(uaCheckQueue(list, now, 10).map(e => e.id), ['steam:3', 'steam:2']);
  assert.equal(uaCheckQueue(list, now, 1).length, 1);
  const p = uaCheckPatch(list[2], [{ url: URL1 }], 7);
  assert.equal(p.patch.steam.uaFan, URL1);
  assert.equal(p.patch.steam.uaFanAt, 7);
  assert.equal(uaCheckPatch(list[2], [], 7).patch.steam.uaFan, '');
});

test('store data refresh keeps the fan-translation check', () => {
  const cur = game(20, { deck: 1, uaFan: URL1, uaFanAt: 9 });
  const item = { appId: 20, name: 'G20', genres: [], tagIds: [], developers: [], deck: 3, uaOfficial: false, uaAudio: false, reviewPercent: 0, reviewCount: 0, reviewScore: 0 };
  const plan = planSync([cur], [{ appId: 20, name: 'G20', playtimeMinutes: 0, lastPlayed: 0 }], { 20: item }, 1000);
  const steam = plan.meta[0].patch.steam;
  assert.equal(steam.deck, 3);
  assert.equal(steam.uaFan, URL1);
  assert.equal(steam.uaFanAt, 9);
});

import { parseKuliPage, kuliFanMap } from '../worker/steam-core.mjs';
import { kuliPatches } from '../js/steamsync.js';
import { matches, isFiltered } from '../js/filters.js';

const rec = (appId, verdict, desc, href = '') => `<div data-panel="{}" role="button" class="recommendation" ><div><a data-ds-appid="${appId}" data-ds-itemkey="App_${appId}" class="store_capsule" data-ds-appid="${appId}" href="x"></a></div>
<a href="x" class="recommendation_link"><div class="recommendation_midcol"><div class="recommendation_stats"><div class="recommendation_type_ctn"><img src='x'>
<span class='color_${verdict}'>X</span><span class="curator_review_date">1</span></div></div>
<div class="recommendation_desc">${desc}</div>
${href ? `<div class="recommendation_readmore"><a href="${href}" target="_blank" rel="noreferrer  noopener">Read<span class="bb_link_host">[x]</span></a></div>` : ''}
</div></a></div>`;

test('KULI curator page: fan translations only, link out of the link filter', () => {
  const html = rec(10, 'informational', 'Українізатор від Parapando &amp; litarry', 'https://steamcommunity.com/linkfilter/?u=https%3A%2F%2Fkuli.com.ua%2Fgame-10')
    + rec(11, 'recommended', 'Офіційна локалізація від розробника.')
    + rec(12, 'informational', 'Повна текстова ручна неофіційна локалізація від RGM.')
    + rec(13, 'not_recommended', 'Неофіційна локалізація від російського розробника.')
    + rec(14, 'informational', 'Машинний переклад', 'javascript:alert(1)');
  const page = parseKuliPage({ success: 1, total_count: '5', results_html: html });
  assert.equal(page.total, 5);
  assert.equal(page.recs.length, 5);
  const map = kuliFanMap(page.recs);
  assert.deepEqual(Object.keys(map), ['10', '12', '14']);
  assert.equal(map[10].text, 'Українізатор від Parapando & litarry');
  assert.equal(map[10].url, 'https://kuli.com.ua/game-10');
  assert.equal(map[14].url, '');
  assert.equal(parseKuliPage({ success: false }), null);
});

test('KULI list marks Steam games and is cleared when it disappears', () => {
  const a = game(10, { deck: 1 }), b = game(11, { kuli: { text: 'Українізатор', url: '' } });
  const meta = kuliPatches([a, b, null], { 10: { text: 'Українізатор від X', url: 'https://kuli.com.ua/g' } });
  assert.deepEqual(meta.map(m => m.id), ['steam:10', 'steam:11']);
  assert.deepEqual(meta[0].patch.steam.kuli, { text: 'Українізатор від X', url: 'https://kuli.com.ua/g' });
  assert.equal(meta[1].patch.steam.kuli, undefined);
  const marked = sanitize({ ...a, steam: meta[0].patch.steam });
  assert.ok(hasMark(marked, 'uaFanTranslation'));
  assert.deepEqual(kuliPatches([marked], { 10: { text: 'Українізатор від X', url: 'https://kuli.com.ua/g' } }), []);
});

test('Ukrainian filter: official and fan complement each other', () => {
  const off = game(1, { uaOfficial: true });
  const fan = sanitize({ ...game(2, {}), uaFanTranslation: true });
  const both = game(3, { uaOfficial: true, uaFan: URL1 });
  const none = game(4, {});
  const pick = ua => [off, fan, both, none].filter(e => matches(e, { ua })).map(e => e.steamAppId);
  assert.deepEqual(pick('any'), [1, 2, 3]);
  assert.deepEqual(pick('official'), [1, 3]);
  assert.deepEqual(pick('fan'), [2, 3]);
  assert.deepEqual(pick('none'), [4]);
  assert.deepEqual(pick('all'), [1, 2, 3, 4]);
  assert.ok(isFiltered({ ua: 'fan' }));
  assert.ok(!isFiltered({ ua: 'all' }));
});

import { isUaTranslation } from '../worker/steam-core.mjs';

test('guides written in Ukrainian are not translations', () => {
  for (const t of ['7.40b (Лідер) Перша українська керрі ліна', 'Medusa Gorgona- Ukrainian guides №1', '7.31b (Підтримка) UKRAINIAN RUBICK', 'Українська збірка на АА Сапорта'])
    assert.equal(isUaTranslation(t, 'Гайд на героя'), false, t);
  for (const t of ['Українізатор для Portal 2', 'Ukrainian localization', 'UA translation [v1.2]', 'Українська локалізація', 'Українські субтитри'])
    assert.equal(isUaTranslation(t), true, t);
  assert.equal(isUaTranslation('Text pack', 'Повний українізатор тексту'), true);
  assert.equal(isUaTranslation('Ukrainian pack', 'Ukrainian language for the game'), true);
});

test('"not a translation": rejected files are skipped and stop counting', () => {
  const URL2 = 'https://steamcommunity.com/sharedfiles/filedetails/?id=2';
  const e = sanitize({ ...game(30, { uaFan: URL1, uaFanAt: 5, kuli: { text: 'Українізатор', url: '' } }), uaNotFan: ['1', 'kuli', 'evil<'] });
  assert.deepEqual(e.uaNotFan, ['1', 'kuli']);
  assert.ok(!hasMark(e, 'uaFanTranslation'));
  const p = uaCheckPatch(e, [{ id: '1', url: URL1 }, { id: '2', url: URL2 }], 9);
  assert.equal(p.patch.steam.uaFan, URL2);
  assert.ok(hasMark(sanitize({ ...e, steam: p.patch.steam }), 'uaFanTranslation'));
  assert.equal(uaCheckPatch(e, [{ id: '1', url: URL1 }], 9).patch.steam.uaFan, '');
  // A check made before the stricter rules is redone.
  assert.equal(uaCheckQueue([game(31, { uaFanAt: UA_RULES_SINCE - 1 })], UA_RULES_SINCE + 1000, 5).length, 1);
});

test('several found fan translations can be marked and unmarked one by one', async () => {
  const { uaFanMarked, uaFanPick } = await import('../js/logic.js');
  let e = sanitize({ id: 'steam:40', title: 'G', uaFanYes: ['1', 'kuli', '1', 'bad<'] });
  assert.deepEqual(e.uaFanYes, ['1', 'kuli']);
  e = sanitize({ id: 'steam:41', title: 'G' });
  assert.deepEqual(e.uaFanYes, []);
  e = { ...e, ...uaFanPick(e, '1', URL1, true) };
  e = { ...e, ...uaFanPick(e, '2', URL2, true) };
  assert.deepEqual(e.uaFanYes, ['1', '2']);
  assert.ok(e.uaFanTranslation && uaFanMarked(e, '1', URL1) && uaFanMarked(e, '2', URL2));
  assert.equal(e.uaFanTranslationUrl, URL1);
  e = { ...e, ...uaFanPick(e, '1', URL1, false) };
  assert.ok(!uaFanMarked(e, '1', URL1) && uaFanMarked(e, '2', URL2));
  assert.ok(e.uaFanTranslation);
  assert.equal(e.uaFanTranslationUrl, '');
  e = { ...e, ...uaFanPick(e, '2', URL2, false) };
  assert.ok(!e.uaFanTranslation);
  // Marked before v10: only by its link.
  const old = sanitize({ id: 'steam:42', title: 'G', uaFanTranslation: true, uaFanTranslationUrl: URL1 });
  assert.ok(uaFanMarked(old, '1', URL1) && !uaFanMarked(old, '2', URL2));
  const both = { ...old, ...uaFanPick(old, '2', URL2, true) };
  assert.ok(uaFanMarked(both, '1', URL1) && uaFanMarked(both, '2', URL2));
});
