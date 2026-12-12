// Local stand-in for the Cloudflare proxy, for trying the app without a Steam
// key: answers like worker/index.mjs, with made-up Steam data.
//   node tools/dev-proxy.mjs            → http://localhost:8787
// In the app (browser console): localStorage['ogav.proxy'] = 'http://localhost:8787'
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import worker from '../worker/index.mjs';

const items = JSON.parse(readFileSync(new URL('../tests/fixtures/getitems.json', import.meta.url), 'utf8'));
const day = 86400;
const now = Math.floor(Date.now() / 1000);
const games = [
  { appid: 1145360, name: 'Hades', playtime_forever: 3120, rtime_last_played: now - 3 * day },
  { appid: 1643320, name: 'S.T.A.L.K.E.R. 2: Heart of Chornobyl', playtime_forever: 2400, rtime_last_played: now - 200 * day },
  { appid: 413150, name: 'Stardew Valley', playtime_forever: 0, rtime_last_played: 0 },
];
const cache = new Map();
globalThis.caches = { default: {
  match: async req => (cache.has(req.url) ? new Response(cache.get(req.url)) : undefined),
  put: async (req, res) => { cache.set(req.url, await res.text()); },
} };
globalThis.fetch = async url => {
  if (url.includes('ResolveVanityURL')) return Response.json({ response: { success: 1, steamid: '76561197960287930' } });
  if (url.includes('GetOwnedGames')) return Response.json({ response: { game_count: games.length, games } });
  if (url.includes('GetItems')) return Response.json(items);
  return new Response('{}', { status: 404 });
};
const env = { STEAM_KEY: 'dev', ALLOWED_ORIGINS: 'http://localhost:8765,http://127.0.0.1:8765' };

createServer(async (req, res) => {
  const r = await worker.fetch(new Request('http://localhost:8787' + req.url, { method: req.method, headers: req.headers }), env);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(await r.text());
}).listen(8787, () => console.log('dev proxy on http://localhost:8787'));
