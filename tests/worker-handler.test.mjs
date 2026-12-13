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
    match: async req => { calls.push('cache'); return store.has(req.url) ? new Response(store.get(req.url)) : undefined; },
    put: async (req, res) => { calls.push('cache'); store.set(req.url, await res.text()); },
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
    if (url.includes('storesearch') && url.includes('term=Hades')) return Response.json({ total: 2, items: [{ type: 'app', name: 'Hades', id: 1145360 }, { type: 'dlc', name: 'Hades OST', id: 5 }] });
    if (url.includes('storesearch') && url.includes('term=Nothing')) return Response.json({ total: 0, items: [] });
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
  assert.ok(!calls.some(c => c !== 'cache' && !c.includes('key=test-key') && !c.includes('GetItems')));
  const other = await get('/owned?profile=someone', 'https://evil.example');
  assert.equal(other.headers.get('access-control-allow-origin'), null);
});

test('owned: private library and bad profile', async () => {
  assert.equal((await get('/owned?profile=76561198297845645')).status, 403);
  assert.equal((await get('/owned?profile=' + encodeURIComponent('a b c'))).status, 400);
});

test('items: the same batch again is served from the cache', async () => {
  const first = await (await get('/items?ids=1145360,1643320,5')).json();
  assert.equal(first.items[1145360].deck, 3);
  assert.equal(first.items[5], null);
  const n = calls.filter(c => c.includes('GetItems')).length;
  const second = await (await get('/items?ids=5,1643320,1145360')).json();
  assert.equal(second.items[1145360].reviewPercent, 97);
  assert.equal(calls.filter(c => c.includes('GetItems')).length, n);
});

test('items: a batch of 100 stays far below the 50-subrequest limit', async () => {
  const ids = Array.from({ length: 100 }, (_, i) => i + 1);
  const res = await get('/items?ids=' + ids.join(','));
  assert.equal(res.status, 200);
  assert.equal(Object.keys((await res.json()).items).length, 100);
  assert.ok(calls.length <= 3, `subrequests: ${calls.length}`);
});

test('no key → clear error; unknown path → 404', async () => {
  const res = await worker.fetch(new Request('https://proxy.example/items?ids=1'), {});
  assert.equal(res.status, 500);
  assert.equal((await get('/nope')).status, 404);
});

test('family: token goes in the POST body, two Steam calls, no cache, own games left out', async () => {
  const b64url = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const me = '76561198297845645';
  const token = `${b64url({ alg: 'EdDSA' })}.${b64url({ sub: me, exp: 4102444800 })}.sig`;
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    calls.push(String(url));
    if (url.includes('GetFamilyGroupForUser')) return Response.json({ response: { family_groupid: '777', family_group: { name: 'Home' } } });
    if (url.includes('GetSharedLibraryApps')) return Response.json({ response: { apps: [
      { appid: 1091500, name: 'Cyberpunk 2077', owner_steamids: ['76561198000000001'], app_type: 1 },
      { appid: 620, name: 'Portal 2', owner_steamids: [me], app_type: 1 },
    ] } });
    return prevFetch(url);
  };
  const post = body => worker.fetch(new Request('https://proxy.example/family', {
    method: 'POST', body, headers: { origin: 'https://tavi599.github.io' } }), env);
  const res = await post(JSON.stringify({ token }));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), null);
  const body = await res.json();
  assert.deepEqual(body, { steamId: me, familyName: 'Home', games: [{ appId: 1091500, name: 'Cyberpunk 2077', playtimeMinutes: 0, lastPlayed: 0 }] });
  assert.equal(calls.length, 2);
  assert.ok(!calls.some(c => c.includes('test-key')));

  assert.equal((await post('{"token":"nope"}')).status, 400);
  globalThis.fetch = async () => new Response('', { status: 401 });
  const expired = await post(JSON.stringify({ token }));
  assert.equal(expired.status, 401);
  assert.equal((await expired.json()).error, 'token_expired');
  assert.equal((await get('/family')).status, 405);
});

test('discover: one Steam search per tag set, cached per set', async () => {
  const query = JSON.parse(readFileSync(new URL('./fixtures/query.json', import.meta.url), 'utf8'));
  const realFetch = globalThis.fetch;
  globalThis.fetch = async url => { calls.push(String(url)); return url.includes('IStoreQueryService') ? Response.json(query) : realFetch(url); };
  const body = await (await get('/discover?sets=122.1695,1742')).json();
  assert.equal(calls.filter(c => c.includes('IStoreQueryService')).length, 2);
  assert.equal(body.items[1091500].deck, 3);
  await get('/discover?sets=1742,4182');
  assert.equal(calls.filter(c => c.includes('IStoreQueryService')).length, 3);
  assert.equal((await get('/discover?sets=')).status, 400);
});

test('search: one store search per title, a failed one is null, no cache', async () => {
  const res = await get('/search?t=Hades&t=Nothing&t=Broken&t=Hades');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.results, { Hades: [{ appId: 1145360, name: 'Hades' }], Nothing: [], Broken: null });
  assert.equal(calls.filter(c => c.includes('storesearch')).length, 3);
  assert.equal(calls.includes('cache'), false);
  assert.equal((await get('/search')).status, 400);
  const many = Array.from({ length: 30 }, (_, i) => 't=Game' + i).join('&');
  await get('/search?' + many);
  assert.ok(calls.filter(c => c.includes('storesearch')).length <= 3 + 20);
});
