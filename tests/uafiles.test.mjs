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
