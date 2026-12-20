import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RU_CURATORS, buildRuIndex, sanitizeRuIndex, ruSources, isRuDev, isIgnored, setIgnored, mergeIgnored, sanitizeIgnored, ignoredList, filterIgnored, hiddenFromOffers } from '../js/ru.js';
import { RU_CURATORS as WORKER_CURATORS, ruMap, parseCuratorPage, curatorPageUrl } from '../worker/steam-core.mjs';
import { sanitize, readBackup, makeBackup } from '../js/logic.js';
import { makeCloud, readCloud, ignoredNeedsUpload } from '../js/cloud.js';
import worker from '../worker/index.mjs';

test('page and worker trust the same curators', () => {
  assert.deepEqual(RU_CURATORS.map(c => c.id), WORKER_CURATORS);
});

test('worker keeps only "not recommended" reviews', () => {
  const map = ruMap([
    { appId: 1, verdict: 'not_recommended', text: 'Російська гра' },
    { appId: 2, verdict: 'recommended', text: 'Є українська локалізація' },
    { appId: 3, verdict: 'informational', text: 'Один із розробників — білорус.' },
    { appId: 4, verdict: 'not_recommended', text: 'x'.repeat(400) },
  ]);
  assert.deepEqual(Object.keys(map), ['1', '4']);
  assert.equal(map[4].length, 160);
  assert.match(curatorPageUrl(45525669, 200), /curator\/45525669\/ajaxgetfilteredrecommendations\/\?query=&start=200&count=100/);
  assert.equal(parseCuratorPage({ success: 0 }), null);
});

const index = buildRuIndex([{ 10: 'Російська гра', 11: 'Видавці — росіяни' }, { 10: 'Російська гра' }, {}], 5);

test('index: compact, shared texts, needs every curator', () => {
  assert.equal(index.at, 5);
  assert.deepEqual(index.texts, ['Російська гра', 'Видавці — росіяни']);
  assert.deepEqual(index.apps[10], [[0, 0], [1, 0]]);
  assert.equal(buildRuIndex([{ 1: 'a' }, null, {}], 5), null);
  assert.equal(buildRuIndex([{}], 5), null);
  assert.deepEqual(sanitizeRuIndex(JSON.parse(JSON.stringify(index))), index);
  assert.equal(sanitizeRuIndex({ texts: 'x' }), null);
});

test('sources name the curators; the person\'s mark wins', () => {
  assert.deepEqual(ruSources(10, index).map(s => s.curator.name), ['Український Гік', 'Sho Po Razraby?']);
  assert.equal(ruSources(10, index)[0].text, 'Російська гра');
  assert.deepEqual(ruSources(99, index), []);
  assert.deepEqual(ruSources(10, null), []);
  assert.equal(isRuDev(10, { ruIndex: index }), true);
  assert.equal(isRuDev(12, { ruIndex: index }), false);
  assert.equal(isRuDev(10, { ruIndex: index, entry: { ruMark: 'no' } }), false);
  assert.equal(isRuDev(12, { ruIndex: index, entry: { ruMark: 'yes' } }), true);
  assert.equal(isRuDev(null, { entry: { ruMark: 'yes' } }), true);
});

test('entry keeps a valid ruMark only; old backups still load', () => {
  assert.equal(sanitize({ id: 'steam:10', title: 'A', ruMark: 'yes' }).ruMark, 'yes');
  assert.equal(sanitize({ id: 'steam:10', title: 'A', ruMark: 'maybe' }).ruMark, '');
  assert.equal(sanitize({ id: 'steam:10', title: 'A' }).ruMark, '');
  assert.equal(readBackup({ ...makeBackup([{ id: 'steam:1', title: 'A' }]), version: 5 }).length, 1);
});

test('ignore list: add, remove, merge by newer change', () => {
  let ign = setIgnored({}, 10, 'Game', true, 100);
  assert.equal(isIgnored(10, ign), true);
  assert.equal(isIgnored(11, ign), false);
  ign = setIgnored(ign, 10, '', false, 200);
  assert.equal(isIgnored(10, ign), false);
  assert.equal(ign[10].title, 'Game');
  assert.deepEqual(setIgnored(ign, 0, 'x', true, 1), ign);
  const other = setIgnored(setIgnored({}, 10, 'Game', true, 150), 12, 'B', true, 160);
  const merged = mergeIgnored(ign, other);
  assert.equal(isIgnored(10, merged), false);   // removal at 200 is newer than the add at 150
  assert.equal(isIgnored(12, merged), true);
  assert.deepEqual(ignoredList(merged).map(g => g.appId), [12]);
  assert.deepEqual(sanitizeIgnored({ abc: {}, 5: null, 7: { title: 'x', at: 1 } }), { 7: { title: 'x', at: 1 } });
});

test('offers skip ignored games and, by setting, RU-flagged ones', () => {
  const ignored = setIgnored({}, 11, 'B', true, 1);
  assert.equal(hiddenFromOffers(10, { ruIndex: index, ignored }), true);
  assert.equal(hiddenFromOffers(10, { ruIndex: index, ignored, hideRu: false }), false);
  assert.equal(hiddenFromOffers(11, { ruIndex: index, ignored, hideRu: false }), true);
  assert.equal(hiddenFromOffers(10, { ruIndex: index, entry: { ruMark: 'no' } }), false);
  assert.equal(hiddenFromOffers(12, { ruIndex: index }), false);
});

test('cloud file carries the ignore list', () => {
  const ignored = setIgnored({}, 10, 'Game', true, 100);
  const back = readCloud(JSON.parse(JSON.stringify(makeCloud([], [], { ignored }, 5))));
  assert.deepEqual(back.ignored, ignored);
  assert.equal(ignoredNeedsUpload(ignored, back.ignored), false);
  assert.equal(ignoredNeedsUpload(setIgnored(ignored, 11, 'B', true, 101), back.ignored), true);
  assert.equal(ignoredNeedsUpload({}, back.ignored), false);
});

test('proxy /ru: trusted curators only, one curator per request under 50 subrequests', async () => {
  const calls = [];
  const cache = new Map();
  globalThis.caches = { default: {
    match: async r => { calls.push('cache'); return cache.has(r.url) ? new Response(cache.get(r.url)) : undefined; },
    put: async (r, res) => { calls.push('cache'); cache.set(r.url, await res.text()); },
  } };
  const block = (id, v) => `<div class="recommendation"><a data-ds-appid="${id}"></a><span class='color_${v}'>x</span><div class="recommendation_desc">Російська гра</div></div>`;
  globalThis.fetch = async url => {
    calls.push(String(url));
    const start = Number(new URL(url).searchParams.get('start'));
    return Response.json({ success: 1, total_count: 9000, results_html: block(start + 1, 'not_recommended') + block(start + 2, 'recommended') });
  };
  const env = { STEAM_KEY: 'k', ALLOWED_ORIGINS: 'https://tavi599.github.io' };
  const get = p => worker.fetch(new Request('https://proxy.example' + p, { headers: { origin: 'https://tavi599.github.io' } }), env);
  assert.equal((await get('/ru?curator=123')).status, 400);
  const res = await get('/ru?curator=45525669');
  assert.equal(res.status, 200);
  const { apps } = await res.json();
  assert.equal(apps[1], 'Російська гра');
  assert.equal(apps[2], undefined);
  assert.equal(Object.keys(apps).length, 45);
  assert.ok(calls.length <= 50, `subrequests: ${calls.length}`);
  calls.length = 0;
  await get('/ru?curator=45525669');
  assert.deepEqual(calls, ['cache']);
});

test('filterIgnored: by title in any case or by exact app id', () => {
  const list = [{ appId: 10, title: 'Half-Life' }, { appId: 220, title: 'Portal' }, { appId: 400, title: '' }];
  assert.equal(filterIgnored(list, '').length, 3);
  assert.deepEqual(filterIgnored(list, ' half ').map(g => g.appId), [10]);
  assert.deepEqual(filterIgnored(list, '220').map(g => g.appId), [220]);
  assert.deepEqual(filterIgnored(list, '22').map(g => g.appId), []);
});
