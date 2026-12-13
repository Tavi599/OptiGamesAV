// OptiGames proxy (Cloudflare Worker). Steam's Web API needs a key and does
// not let browser pages read its answers (CORS), so the app asks here.
//
//   GET /owned?profile=<profile link | SteamID64 | custom name>
//       → { steamId, games: [{ appId, name, playtimeMinutes, lastPlayed }] }
//   GET /items?ids=620,1145360,…   (up to 100)
//       → { items: { [appId]: { genres, deck, uaOfficial, reviewPercent, … } } }
//   GET /search?t=Hades&t=Control   (up to 20 titles)
//       → { results: { [title]: [{ appId, name }] | null } }   (null = Steam did not answer)
//       Steam store search, to find games from other stores (Epic) on Steam.
//   GET /uafiles?appid=620
//       → { files: [{ id, title, kind: 'guide'|'workshop', url, updated }] }
//       Ukrainian fan translations among the game's Steam guides and Workshop items.
//   GET /kuli
//       → { apps: { [appId]: { text, url } } }
//       Fan Ukrainian translations listed by the KULI catalog's Steam curator.
//   GET /ru?curator=43029389   (one of RU_CURATORS)
//       → { apps: { [appId]: text } }
//       Games the curator does not recommend: it warns about Russian developers.
//   GET /discover?sets=122.1695,1742   (up to 10 sets of up to 3 Steam tag ids)
//       → { items: { [appId]: { name, genres, tagIds, deck, reviewPercent, released, price, … } } }
//       Best-selling released games that carry all tags of a set (for recommendations).
//       &sale=1: only games on sale now, up to 100 per set (for deals); &page=N: the next 100.
//   GET /prices?ids=620,1145360,…   (up to 100)
//       → { prices: { [appId]: { name, final, original, pct, ends, cover, header } | null } }
//       Steam store prices in the Ukrainian region, in kopecks.
//   GET /wishlist?steamid=7656119…
//       → { games: [{ appId, added }] }   (the profile must be public)
//   GET /lows?ids=620,1145360,…   (up to 10)
//       → { lows: { [appId]: { m6: { cut, at } | null, y2: { cut, at } | null } } }
//       One bulk ITAD lookup + one history call per game (games ITAD does not
//       know come back with nulls; games whose history failed are left out).
//       ITAD's rate limit → 429 { error: 'itad_rate_limit', retryAfter } (seconds).
//       Biggest Steam discount (%) over 6 months and 2 years, from IsThereAnyDeal.
//   POST /family   body: { "token": "<the person's Steam web token>" }
//       → { steamId, familyName, games: [{ appId, name, playtimeMinutes, lastPlayed }] }
//       The token travels in the body (never in the URL, so it is not in
//       logs), is passed on to Steam and is not stored or cached anywhere.
//
// Secrets / variables (Cloudflare dashboard → Worker → Settings → Variables):
//   STEAM_KEY        Steam Web API key (secret)
//   ITAD_KEY         IsThereAnyDeal API key (secret; without it /lows answers no_itad_key)
//   ALLOWED_ORIGINS  comma-separated, e.g. https://tavi599.github.io,http://localhost:8765
import { pricesUrl, parsePrices, wishlistUrl, parseWishlist, itadBulkLookupUrl, itadBulkBody, parseItadBulk, itadHistoryUrl, lowsFromHistory, WINDOWS, LOWS_BATCH } from './deals-core.mjs';
import { DISCOVER_MAX_PAGE, parseSets, discoverUrl, parseDiscover, tokenInfo, familyGroupUrl, sharedAppsUrl, parseFamilyGroup, parseSharedApps, parseProfile, vanityUrl, ownedGamesUrl, recentGamesUrl, mergeRecent, itemsUrl, storeSearchUrl, parseTitles, parseStoreSearch, parseVanity, parseOwned, parseItems, parseIds, allowedOrigin, uaSearchUrls, parseUaFiles, kuliPageUrl, kuliFanMap, KULI_PAGE, KULI_MAX_PAGES, curatorPageUrl, parseCuratorPage, ruMap, RU_CURATORS, RU_MAX_PAGES } from './steam-core.mjs';

const OWNED_TTL = 300;          // seconds: library and hours change while playing
const ITEM_TTL = 24 * 3600;     // seconds: store data changes rarely

function reply(body, status, origin, maxAge = 0) {
  const headers = { 'content-type': 'application/json; charset=utf-8', 'vary': 'Origin' };
  if (origin) headers['access-control-allow-origin'] = origin;
  if (maxAge) headers['cache-control'] = `public, max-age=${maxAge}`;
  return new Response(JSON.stringify(body), { status, headers });
}

async function steamJson(url) {
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw Object.assign(new Error(`steam ${res.status}`), { status: res.status });
  return res.json();
}

// One edge-cache entry per batch of ids, keyed by a synthetic URL. A Worker on the
// free plan may make only 50 subrequests per request, and every cache.match/put
// counts, so a per-app cache broke on batches of 50+ games.
const itemsKey = ids => new Request(`https://optigames-cache/items3/${[...ids].sort((a, b) => a - b).join(',')}`);

// One store search per title; a title Steam fails to answer comes back null,
// so the app asks again later instead of taking it for "not on Steam".
async function search(titles) {
  const out = {};
  await Promise.all(titles.map(async t => {
    try { out[t] = parseStoreSearch(await steamJson(storeSearchUrl(t))); } catch { out[t] = null; }
  }));
  return out;
}

async function items(ids) {
  const cache = caches.default;
  const key = itemsKey(ids);
  const hit = await cache.match(key).catch(() => null);
  if (hit) return hit.json();
  const fresh = parseItems(await steamJson(itemsUrl(ids))) || {};
  // Unknown or delisted apps come back as null so the app does not ask again every time.
  const out = {};
  for (const id of ids) out[id] = fresh[id] || null;
  await cache.put(key, new Response(JSON.stringify(out), { headers: { 'cache-control': `max-age=${ITEM_TTL}` } })).catch(() => {});
  return out;
}

const uaKey = appId => new Request(`https://optigames-cache/uafiles2/${appId}`);

async function uaFiles(env, appId) {
  const cache = caches.default;
  const hit = await cache.match(uaKey(appId)).catch(() => null);
  if (hit) return hit.json();
  const answers = await Promise.all(uaSearchUrls(env.STEAM_KEY, appId).map(u => steamJson(u).catch(() => null)));
  if (answers.every(a => !a)) throw Object.assign(new Error('steam'), { status: 502 });
  const files = parseUaFiles(answers, appId);
  await cache.put(uaKey(appId), new Response(JSON.stringify(files), { headers: { 'cache-control': `max-age=${ITEM_TTL}` } })).catch(() => {});
  return files;
}

// One cache entry per tag set, so a library that shifts one tag reuses the rest.
const discoverKey = (tags, sale, page = 0) => new Request(`https://optigames-cache/${sale ? 'discover-sale' : 'discover'}/v1/${tags.join('.')}${page ? `/p${page}` : ''}`);
const SALE_TTL = 3 * 3600;   // sales start and end during the day
async function discoverSet(tags, sale = false, page = 0) {
  const cache = caches.default;
  const hit = await cache.match(discoverKey(tags, sale, page)).catch(() => null);
  if (hit) return hit.json();
  const list = parseDiscover(await steamJson(discoverUrl(tags, { sale, page })));
  if (!list) throw Object.assign(new Error('steam'), { status: 502 });
  await cache.put(discoverKey(tags, sale, page), new Response(JSON.stringify(list), { headers: { 'cache-control': `max-age=${sale ? SALE_TTL : ITEM_TTL}` } })).catch(() => {});
  return list;
}

async function discover(sets, sale = false, page = 0) {
  const answers = await Promise.all(sets.map(tags => discoverSet(tags, sale, page).catch(() => null)));
  if (answers.every(a => !a)) throw Object.assign(new Error('steam'), { status: 502 });
  const out = {};
  for (const list of answers) for (const it of list || []) out[it.appId] = it;
  return out;
}

// Every review of a Steam curator, page by page, cached under `key`;
// pick() turns the reviews into the answer.
async function curatorAll(key, pageUrl, maxPages, pick) {
  const cache = caches.default;
  const hit = await cache.match(key).catch(() => null);
  if (hit) return hit.json();
  const page = async start => {
    const res = await fetch(pageUrl(start), { headers: { accept: 'application/json' } });
    if (!res.ok) throw Object.assign(new Error(`store ${res.status}`), { status: res.status });
    return parseCuratorPage(await res.json());
  };
  const first = await page(0);
  if (!first) throw Object.assign(new Error('store'), { status: 502 });
  const pages = Math.min(maxPages, Math.ceil(first.total / KULI_PAGE));
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => page((i + 1) * KULI_PAGE).catch(() => null)));
  const apps = pick([first, ...rest].flatMap(p => p?.recs || []));
  // A partial answer is cached for an hour only, a full one for a day.
  const ttl = rest.every(Boolean) ? ITEM_TTL : 3600;
  await cache.put(key, new Response(JSON.stringify(apps), { headers: { 'cache-control': `max-age=${ttl}` } })).catch(() => {});
  return apps;
}

const KULI_KEY = new Request('https://optigames-cache/kuli/v1');
const kuli = () => curatorAll(KULI_KEY, kuliPageUrl, KULI_MAX_PAGES, kuliFanMap);
const ru = curator => curatorAll(new Request(`https://optigames-cache/ru/v1/${curator}`),
  start => curatorPageUrl(curator, start), RU_MAX_PAGES, ruMap);
// Deals. Prices change during sales, so they are cached for an hour; the
// discount history for half a day. Each request makes a fixed number of
// subrequests (free plan: 50), never one per game.
const PRICE_TTL = 3600;
const LOWS_TTL = 12 * 3600;
const pricesKey = ids => new Request(`https://optigames-cache/prices4/${[...ids].sort((a, b) => a - b).join(',')}`);
const wishKey = steamId => new Request(`https://optigames-cache/wishlist1/${steamId}`);
const lowsKey = ids => new Request(`https://optigames-cache/lows2/${[...ids].sort((a, b) => a - b).join(',')}`);

async function cached(key, ttl, make) {
  const cache = caches.default;
  const hit = await cache.match(key).catch(() => null);
  if (hit) return hit.json();
  const value = await make();
  await cache.put(key, new Response(JSON.stringify(value), { headers: { 'cache-control': `max-age=${ttl}` } })).catch(() => {});
  return value;
}

const prices = ids => cached(pricesKey(ids), PRICE_TTL, async () => {
  const fresh = parsePrices(await steamJson(pricesUrl(ids)));
  if (!fresh) throw Object.assign(new Error('steam'), { status: 502 });
  const out = {};
  for (const id of ids) out[id] = fresh[id] || null;
  return out;
});

const wishlist = steamId => cached(wishKey(steamId), PRICE_TTL, async () => {
  const games = parseWishlist(await steamJson(wishlistUrl(steamId)));
  if (!games) throw Object.assign(new Error('steam'), { status: 502 });
  return games;
});

// A key pasted into the dashboard can carry a stray space or line break.
const itadKey = env => String(env.ITAD_KEY || '').trim();

async function itadJson(url, init) {
  const res = await fetch(url, { ...init, headers: { accept: 'application/json', ...(init?.headers || {}) } });
  if (!res.ok) {
    const why = await res.json().catch(() => null);
    throw Object.assign(new Error(`itad ${res.status}`), { status: res.status, retryAfter: Number(res.headers.get('retry-after')) || 0,
      reason: String(why?.reason_phrase || '').slice(0, 200), step: url.includes('/lookup/') ? 'lookup' : 'history' });
  }
  return res.json();
}

// Subrequests per request: cache match + 1 lookup + up to LOWS_BATCH histories + cache put.
async function lows(env, ids) {
  const cache = caches.default;
  const key = lowsKey(ids);
  const hit = await cache.match(key).catch(() => null);
  if (hit) return hit.json();
  const gameIds = parseItadBulk(await itadJson(itadBulkLookupUrl(itadKey(env)),
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: itadBulkBody(ids) }), ids);
  const now = Date.now();
  const out = {};
  let failed = null;
  await Promise.all(ids.map(async id => {
    if (!gameIds[id]) { out[id] = { m6: null, y2: null }; return; }
    try {
      out[id] = lowsFromHistory(await itadJson(itadHistoryUrl(itadKey(env), gameIds[id], now - WINDOWS.y2)), now);
    } catch (e) { failed = failed || e; }
  }));
  // Nothing at all: report the error. Partly done: give what there is, cache only a full answer.
  if (failed && !Object.keys(out).length) throw failed;
  if (!failed) await cache.put(key, new Response(JSON.stringify(out), { headers: { 'cache-control': `max-age=${LOWS_TTL}` } })).catch(() => {});
  return out;
}

async function owned(env, profileParam) {
  const profile = parseProfile(profileParam);
  if (!profile) return { error: 'bad_profile', status: 400 };
  const steamId = profile.steamId || parseVanity(await steamJson(vanityUrl(env.STEAM_KEY, profile.vanity)));
  if (!steamId) return { error: 'profile_not_found', status: 404 };
  const games = parseOwned(await steamJson(ownedGamesUrl(env.STEAM_KEY, steamId)));
  // Steam answers an empty object when the library is hidden.
  if (!games) return { error: 'library_private', status: 403, steamId };
  const recent = await steamJson(recentGamesUrl(env.STEAM_KEY, steamId)).catch(() => null);
  return { steamId, games: mergeRecent(games, recent, Date.now()) };
}

// Steam answers 401/403 to an expired or foreign token.
async function family(request) {
  const body = await request.json().catch(() => null);
  const token = typeof body?.token === 'string' ? body.token.trim() : '';
  const info = tokenInfo(token);
  if (!info) return { error: 'bad_token', status: 400 };
  const call = url => steamJson(url).catch(e => {
    if (e.status === 401 || e.status === 403) throw Object.assign(new Error('token'), { code: 'token_expired' });
    throw e;
  });
  try {
    const group = parseFamilyGroup(await call(familyGroupUrl(token, info.steamId)));
    if (!group) return { error: 'no_family', status: 404, steamId: info.steamId };
    const games = parseSharedApps(await call(sharedAppsUrl(token, group.groupId, info.steamId)), info.steamId);
    if (!games) return { error: 'steam_unavailable', status: 502 };
    return { steamId: info.steamId, familyName: group.name, games };
  } catch (e) {
    if (e.code) return { error: e.code, status: 401 };
    throw e;
  }
}

export default {
  async fetch(request, env) {
    const origin = allowedOrigin(request.headers.get('origin') || '', env.ALLOWED_ORIGINS);
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return reply(null, 204, origin);
    if (url.pathname === '/family') {
      if (request.method !== 'POST') return reply({ error: 'method' }, 405, origin);
      try {
        const r = await family(request);
        return reply(r.error ? { error: r.error } : r, r.status || 200, origin);
      } catch (e) {
        return reply({ error: 'steam_unavailable', status: e.status || 0 }, 502, origin);
      }
    }
    if (request.method !== 'GET') return reply({ error: 'method' }, 405, origin);
    if (!env.STEAM_KEY) return reply({ error: 'no_key' }, 500, origin);
    try {
      if (url.pathname === '/owned') {
        const r = await owned(env, url.searchParams.get('profile'));
        return reply(r.error ? { error: r.error, steamId: r.steamId } : r, r.status || 200, origin, r.error ? 0 : OWNED_TTL);
      }
      if (url.pathname === '/items') {
        const ids = parseIds(url.searchParams.get('ids'));
        if (!ids.length) return reply({ error: 'no_ids' }, 400, origin);
        return reply({ items: await items(ids) }, 200, origin, 3600);
      }
      if (url.pathname === '/search') {
        const titles = parseTitles(url.searchParams.getAll('t'));
        if (!titles.length) return reply({ error: 'no_titles' }, 400, origin);
        return reply({ results: await search(titles) }, 200, origin, 24 * 3600);
      }
      if (url.pathname === '/discover') {
        const sets = parseSets(url.searchParams.get('sets'));
        if (!sets.length) return reply({ error: 'no_ids' }, 400, origin);
        const sale = url.searchParams.get('sale') === '1';
        // Next pages of the sale search ("search further" on the Deals page).
        const page = sale ? Math.min(DISCOVER_MAX_PAGE, Math.max(0, Number(url.searchParams.get('page')) | 0)) : 0;
        return reply({ items: await discover(sets, sale, page) }, 200, origin, sale ? 900 : 3600);
      }
      if (url.pathname === '/prices') {
        const ids = parseIds(url.searchParams.get('ids'));
        if (!ids.length) return reply({ error: 'no_ids' }, 400, origin);
        return reply({ prices: await prices(ids) }, 200, origin, 900);
      }
      if (url.pathname === '/wishlist') {
        const steamId = url.searchParams.get('steamid') || '';
        if (!/^7656119\d{10}$/.test(steamId)) return reply({ error: 'bad_profile' }, 400, origin);
        return reply({ games: await wishlist(steamId) }, 200, origin, 900);
      }
      if (url.pathname === '/lows') {
        const ids = parseIds(url.searchParams.get('ids') || url.searchParams.get('appid')).slice(0, LOWS_BATCH);
        if (!ids.length) return reply({ error: 'no_ids' }, 400, origin);
        if (!itadKey(env)) return reply({ error: 'no_itad_key' }, 503, origin);
        try {
          return reply({ lows: await lows(env, ids) }, 200, origin, 3600);
        } catch (e) {
          // ITAD answers 403 "Invalid or expired api key" to a wrong key.
          if (e.status === 403) return reply({ error: 'itad_bad_key' }, 503, origin);
          if (e.status === 429) return reply({ error: 'itad_rate_limit', retryAfter: e.retryAfter || 300 }, 429, origin);
          return reply({ error: 'itad_unavailable', status: e.status || 0, step: e.step || '', reason: e.reason || '' }, 502, origin);
        }
      }
      if (url.pathname === '/kuli') return reply({ apps: await kuli() }, 200, origin, 3600);
      if (url.pathname === '/ru') {
        const curator = Number(url.searchParams.get('curator'));
        if (!RU_CURATORS.includes(curator)) return reply({ error: 'bad_curator' }, 400, origin);
        return reply({ apps: await ru(curator) }, 200, origin, 3600);
      }
      if (url.pathname === '/uafiles') {
        const appId = Number(url.searchParams.get('appid'));
        if (!Number.isInteger(appId) || appId <= 0) return reply({ error: 'no_ids' }, 400, origin);
        return reply({ files: await uaFiles(env, appId) }, 200, origin, 3600);
      }
      if (url.pathname === '/') return reply({ ok: true, service: 'optigames-proxy' }, 200, origin);
      return reply({ error: 'not_found' }, 404, origin);
    } catch (e) {
      return reply({ error: 'steam_unavailable', status: e.status || 0 }, 502, origin);
    }
  },
};
