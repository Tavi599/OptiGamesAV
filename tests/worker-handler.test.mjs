// The Worker's request handler with Steam and the edge cache replaced by fakes.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../worker/index.mjs';

const items = JSON.parse(readFileSync(new URL('./fixtures/getitems.json', import.meta.url), 'utf8'));
const env = { STEAM_KEY: 'test-key', ALLOWED_ORIGINS: 'https://tavi599.github.io' };
let calls;

beforeEach(() => {
  calls = [];
  const store = new Map();
  globalThis.caches = { default: {
    match: async req => (store.has(req.url) ? new Response(store.get(req.url)) : undefined),
    put: async (req, res) => { store.set(req.url, await res.text()); },
  } };
  globalThis.fetch = async url => {
    calls.push(String(url));
    if (url.includes('ResolveVanityURL')) return Response.json({ response: { success: 1, steamid: '76561197960287930' } });
    if (url.includes('GetOwnedGames')) {
      return url.includes('76561197960287930')
        ? Response.json({ response: { game_count: 1, games: [{ appid: 1145360, name: 'Hades', playtime_forever: 60, rtime_last_played: 1 }] } })
        : Response.json({ response: {} });
    }
    if (url.includes('GetItems')) return Response.json(items);
    return new Response('no', { status: 500 });
  };
});

const get = (path, origin = 'https://tavi599.github.io') =>
  worker.fetch(new Request('https://proxy.example' + path, { headers: { origin } }), env);

test('owned: vanity name is resolved, CORS header only for allowed origins', async () => {
  const res = await get('/owned?profile=' + encodeURIComponent('https://steamcommunity.com/id/someone/'));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), 'https://tavi599.github.io');
  const body = await res.json();
  assert.equal(body.steamId, '76561197960287930');
  assert.equal(body.games[0].appId, 1145360);
  assert.ok(!calls.some(c => !c.includes('key=test-key') && !c.includes('GetItems')));
  const other = await get('/owned?profile=someone', 'https://evil.example');
  assert.equal(other.headers.get('access-control-allow-origin'), null);
});

test('owned: private library and bad profile', async () => {
  assert.equal((await get('/owned?profile=76561198297845645')).status, 403);
  assert.equal((await get('/owned?profile=' + encodeURIComponent('a b c'))).status, 400);
});

test('items: second request is served from the cache', async () => {
  const first = await (await get('/items?ids=1145360,1643320,5')).json();
  assert.equal(first.items[1145360].deck, 3);
  assert.equal(first.items[5], null);
  const n = calls.length;
  const second = await (await get('/items?ids=1145360,5')).json();
  assert.equal(second.items[1145360].reviewPercent, 97);
  assert.equal(calls.length, n);
});

test('no key → clear error; unknown path → 404', async () => {
  const res = await worker.fetch(new Request('https://proxy.example/items?ids=1'), {});
  assert.equal(res.status, 500);
  assert.equal((await get('/nope')).status, 404);
});
