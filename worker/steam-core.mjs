// Pure part of the proxy: builds Steam URLs and turns Steam answers into the
// small shapes the app uses. No network here (fetch comes in as an argument
// in index.mjs), so tests/worker.test.mjs runs it on recorded answers.

// Steam ELanguage ids (IStoreBrowseService supported_languages[].elanguage).
export const LANG_UKRAINIAN = 26;

// Steam store tag id → app genre key (js/i18n.js GENRE_NAMES). Only the
// strongest tags of a game are mapped, so a passing tag does not become a genre.
export const TAG_GENRES = {
  19: 'action', 21: 'adventure',
  122: 'rpg', 4231: 'rpg', 4434: 'rpg', 10695: 'rpg', 4474: 'rpg',
  9: 'strategy', 1741: 'strategy', 1676: 'strategy', 4364: 'strategy',
  599: 'simulation', 10235: 'simulation', 87918: 'simulation', 1100687: 'simulation', 16598: 'simulation', 15045: 'simulation',
  1664: 'puzzle', 1625: 'platformer', 5379: 'platformer', 5395: 'platformer',
  1774: 'shooter', 1663: 'shooter', 3814: 'shooter', 699: 'racing', 1644: 'racing', 701: 'sports',
  1743: 'fighting', 4158: 'fighting', 1667: 'horror', 1721: 'horror', 3978: 'horror', 1662: 'survival',
  1716: 'roguelike', 3959: 'roguelike', 42804: 'roguelike', 1628: 'metroidvania', 1687: 'stealth',
  3810: 'sandbox', 1695: 'openWorld', 1742: 'story', 3799: 'visualNovel', 1666: 'cardGame', 32322: 'cardGame',
  4328: 'cityBuilder', 220585: 'cityBuilder', 1708: 'tactics', 14139: 'tactics',
  1685: 'coop', 3843: 'coop', 3859: 'multiplayer', 597: 'casual', 492: 'indie',
};
export const TOP_TAGS = 10;
export const MAX_IDS = 100;

const API = 'https://api.steampowered.com';

// "76561198…", ".../profiles/76561198…/", ".../id/name/" or "name".
export function parseProfile(input) {
  const s = String(input ?? '').trim();
  let m = s.match(/(?:^|\/profiles\/)(7656119\d{10})(?:\/|$)/);
  if (m) return { steamId: m[1] };
  m = s.match(/\/id\/([\w-]{2,64})\/?$/) || s.match(/^([\w-]{2,64})$/);
  if (m) return { vanity: m[1] };
  return null;
}

export const vanityUrl = (key, vanity) =>
  `${API}/ISteamUser/ResolveVanityURL/v1/?key=${encodeURIComponent(key)}&vanityurl=${encodeURIComponent(vanity)}`;

export const ownedGamesUrl = (key, steamId) =>
  `${API}/IPlayerService/GetOwnedGames/v1/?key=${encodeURIComponent(key)}&steamid=${steamId}` +
  '&include_appinfo=1&include_played_free_games=1&skip_unvetted_apps=0';

// Steam sometimes leaves free games out of GetOwnedGames even when they are
// played (seen with Dota 2), so the proxy also asks for the last two weeks.
export const recentGamesUrl = (key, steamId) =>
  `${API}/IPlayerService/GetRecentlyPlayedGames/v1/?key=${encodeURIComponent(key)}&steamid=${steamId}&count=0`;

export function itemsUrl(appIds) {
  const input = {
    ids: appIds.map(appid => ({ appid })),
    context: { language: 'english', country_code: 'UA' },
    data_request: { include_reviews: true, include_platforms: true, include_tag_count: 20,
      include_basic_info: true, include_supported_languages: true, include_assets: true, include_release: true },
  };
  return `${API}/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`;
}

export function parseVanity(json) {
  const r = json?.response;
  return r && r.success === 1 && /^\d{17}$/.test(r.steamid || '') ? r.steamid : null;
}

// Owned games → [{ appId, name, playtimeMinutes, lastPlayed (ms), recentMinutes? }].
// recentMinutes = minutes in the last two weeks, only when there are some.
// An empty answer usually means "game details" are private in Steam.
export function parseOwned(json) {
  const games = json?.response?.games;
  if (!Array.isArray(games)) return null;
  return games.filter(g => Number.isInteger(g.appid)).map(g => ({
    appId: g.appid,
    name: String(g.name || ''),
    playtimeMinutes: Math.max(0, g.playtime_forever | 0),
    lastPlayed: g.rtime_last_played > 0 ? g.rtime_last_played * 1000 : 0,
    ...(g.playtime_2weeks > 0 ? { recentMinutes: g.playtime_2weeks | 0 } : {}),
  }));
}

// Adds recently played games that GetOwnedGames left out. That answer has no
// last-played time, only "within two weeks", so `now` stands in for it.
export function mergeRecent(games, json, now) {
  const recent = json?.response?.games;
  if (!Array.isArray(recent)) return games;
  const have = new Set(games.map(g => g.appId));
  const extra = recent.filter(g => Number.isInteger(g.appid) && !have.has(g.appid)).map(g => ({
    appId: g.appid,
    name: String(g.name || ''),
    playtimeMinutes: Math.max(0, g.playtime_forever | 0),
    lastPlayed: now,
    ...(g.playtime_2weeks > 0 ? { recentMinutes: g.playtime_2weeks | 0 } : {}),
    // Not in GetOwnedGames: may be a free game, may be a family game.
    recent: true,
  }));
  return extra.length ? [...games, ...extra] : games;
}

// --- Steam family library -------------------------------------------------
// There is no documented API for it. IFamilyGroupsService works with the
// person's own short-lived web token (store.steampowered.com/pointssummary/
// ajaxgetasyncconfig → data.webapi_token), not with the Steam key. The proxy
// only passes the token on to Steam and never keeps it.

// The token is a JWT; its payload says whose it is (sub) and when it expires (exp).
// Returns { steamId, exp (ms) } or null. Does not check the signature: Steam does.
export function tokenInfo(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3 || !/^[\w-]+$/.test(parts[1])) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(atob(b64 + '='.repeat((4 - b64.length % 4) % 4)));
    const steamId = String(json.sub || '');
    if (!/^7656119\d{10}$/.test(steamId)) return null;
    return { steamId, exp: Number(json.exp) > 0 ? Number(json.exp) * 1000 : 0 };
  } catch { return null; }
}

export const familyGroupUrl = (token, steamId) =>
  `${API}/IFamilyGroupsService/GetFamilyGroupForUser/v1/?access_token=${encodeURIComponent(token)}&steamid=${steamId}` +
  '&include_family_group_response=1';

export const sharedAppsUrl = (token, groupId, steamId) =>
  `${API}/IFamilyGroupsService/GetSharedLibraryApps/v1/?access_token=${encodeURIComponent(token)}` +
  `&family_groupid=${groupId}&steamid=${steamId}&include_own=1&include_excluded=0&include_non_games=0&language=english`;

// → { groupId, name } or null (not in a family).
export function parseFamilyGroup(json) {
  const r = json?.response;
  const groupId = String(r?.family_groupid || '');
  if (!r || r.is_not_member_of_any_group || !/^\d{1,20}$/.test(groupId) || groupId === '0') return null;
  return { groupId, name: String(r.family_group?.name || '') };
}

// Family games that are NOT the person's own (own ones come from /owned).
// rt_playtime is the person's own minutes in the game, rt_last_played seconds.
export function parseSharedApps(json, steamId) {
  const apps = json?.response?.apps;
  if (!Array.isArray(apps)) return null;
  return apps.filter(a => Number.isInteger(a.appid) && a.appid > 0 && !a.exclude_reason
      && (a.app_type ?? 1) === 1 && !(a.owner_steamids || []).map(String).includes(steamId))
    .map(a => ({
      appId: a.appid,
      name: String(a.name || ''),
      playtimeMinutes: Math.max(0, a.rt_playtime | 0),
      lastPlayed: a.rt_last_played > 0 ? a.rt_last_played * 1000 : 0,
    }));
}

// One store item → what the app keeps about it.
// Newer games keep their pictures under a hashed folder, so the plain
// steam/apps/<id>/library_600x900.jpg address is 404 for them. Steam tells the
// real path: asset_url_format with ${FILENAME} replaced. Relative to
// https://shared.akamai.steamstatic.com/store_item_assets/.
const ASSET_RE = /^steam\/apps\/\d+\/[\w\-./]+\.(?:jpg|jpeg|png|webp)(?:\?t=\d+)?$/;
export function assetPath(assets, field) {
  const fmt = assets?.asset_url_format;
  const file = assets?.[field];
  if (typeof fmt !== 'string' || typeof file !== 'string' || !file) return '';
  const path = fmt.replace('${FILENAME}', file);
  return ASSET_RE.test(path) && !path.includes('..') ? path : '';
}

export function parseItem(item) {
  if (!item || !item.success || !Number.isInteger(item.appid)) return null;
  const tags = (item.tags || []).slice().sort((a, b) => (b.weight || 0) - (a.weight || 0)).slice(0, TOP_TAGS);
  const genres = [...new Set(tags.map(t => TAG_GENRES[t.tagid]).filter(Boolean))];
  const ua = (item.supported_languages || []).find(l => l.elanguage === LANG_UKRAINIAN && l.supported);
  const review = item.reviews?.summary_filtered;
  const released = Number(item.release?.steam_release_date || item.release?.original_release_date) || 0;
  return {
    appId: item.appid,
    name: String(item.name || ''),
    genres,
    tagIds: tags.map(t => t.tagid),
    // Steam Deck: 0 unknown, 1 unsupported, 2 playable, 3 verified
    deck: [0, 1, 2, 3].includes(item.platforms?.steam_deck_compat_category) ? item.platforms.steam_deck_compat_category : 0,
    uaOfficial: Boolean(ua),
    uaAudio: Boolean(ua && ua.full_audio),
    reviewPercent: review ? review.percent_positive | 0 : 0,
    reviewCount: review ? review.review_count | 0 : 0,
    reviewScore: review ? review.review_score | 0 : 0,
    developers: (item.basic_info?.developers || []).map(d => String(d.name || '')).filter(Boolean),
    cover: assetPath(item.assets, 'library_capsule'),
    header: assetPath(item.assets, 'header'),
    // Release date (ms); 0 = Steam does not say.
    released: released > 0 ? released * 1000 : 0,
  };
}

export function parseItems(json) {
  const list = json?.response?.store_items;
  if (!Array.isArray(list)) return null;
  const out = {};
  for (const it of list) { const p = parseItem(it); if (p) out[p.appId] = p; }
  return out;
}

// --- Recommendations ------------------------------------------------------
// New games come from the Steam store's own search (IStoreQueryService/Query,
// no key needed): games that carry ALL tags of a set, best sellers first.
// The app builds the tag sets from the person's library (js/recs.js).
export const DISCOVER_SORT = 12;      // store "top sellers"
export const DISCOVER_COUNT = 50;
export const MAX_SETS = 10;           // 3 subrequests each (cache match, fetch, cache put)
export const MAX_SET_TAGS = 3;
// Adult-only sexual content, frequent nudity/sexual content.
export const DISCOVER_EXCLUDE_DESCRIPTORS = [3, 4];

// "122.1695,1742" → [[122, 1695], [1742]]: sets separated by commas, tags by dots.
export function parseSets(param) {
  const seen = new Set();
  const out = [];
  for (const part of String(param || '').split(',')) {
    const tags = [...new Set(part.split('.').map(Number).filter(n => Number.isInteger(n) && n > 0 && n < 1e7))]
      .sort((a, b) => a - b).slice(0, MAX_SET_TAGS);
    const key = tags.join('.');
    if (!tags.length || seen.has(key)) continue;
    seen.add(key);
    out.push(tags);
    if (out.length >= MAX_SETS) break;
  }
  return out;
}

// sale: only games discounted right now (for the Deals page), more of them.
export const DISCOVER_SALE_COUNT = 100;
export const DISCOVER_MAX_PAGE = 20;
export function discoverUrl(tagIds, { sale = false, page = 0 } = {}) {
  const input = {
    query: {
      start: sale ? page * DISCOVER_SALE_COUNT : 0, count: sale ? DISCOVER_SALE_COUNT : DISCOVER_COUNT, sort: DISCOVER_SORT,
      filters: {
        released_only: true,
        type_filters: { include_games: true },
        content_descriptors_excluded: DISCOVER_EXCLUDE_DESCRIPTORS,
        // Every group must match: the game has all tags of the set.
        tagids_must_match: tagIds.map(id => ({ tagids: [id] })),
        ...(sale ? { price_filters: { min_discount_percent: 1 } } : {}),
      },
    },
    context: { language: 'english', country_code: 'UA' },
    data_request: { include_reviews: true, include_platforms: true, include_tag_count: 20,
      include_basic_info: true, include_supported_languages: true, include_assets: true, include_release: true },
  };
  return `${API}/IStoreQueryService/Query/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`;
}

// One recommended game: the library's item shape plus release date and price.
export function parseRec(item) {
  const base = parseItem(item);
  if (!base) return null;
  const { developers, ...rest } = base;
  const buy = item.best_purchase_option;
  const released = Number(item.release?.steam_release_date || item.release?.original_release_date) || 0;
  return {
    ...rest,
    developers: developers.slice(0, 3),
    released: released > 0 ? released * 1000 : 0,
    free: item.is_free === true,
    price: typeof buy?.formatted_final_price === 'string' ? buy.formatted_final_price.slice(0, 30) : '',
    discount: Math.max(0, Math.min(100, buy?.discount_pct | 0)),
  };
}

// → [rec, …] in the store's order, or null when the answer is not a search result.
export function parseDiscover(json) {
  const list = json?.response?.store_items;
  if (!Array.isArray(list)) return Array.isArray(json?.response?.ids) || json?.response?.metadata ? [] : null;
  return list.map(parseRec).filter(Boolean);
}

// Steam store search by title (for games from other stores: Epic). Public,
// no key. One subrequest per title, so a request carries at most SEARCH_MAX.
export const SEARCH_MAX = 20;
export const SEARCH_TITLE_MAX = 120;
export const storeSearchUrl = term =>
  `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(term)}&l=english&cc=US`;
// Titles from the query (?t=…&t=…): trimmed, unique, at most SEARCH_MAX.
export function parseTitles(list) {
  const out = [];
  for (const t of list || []) {
    const v = String(t || '').trim().slice(0, SEARCH_TITLE_MAX);
    if (v && !out.includes(v)) out.push(v);
  }
  return out.slice(0, SEARCH_MAX);
}
// Store search answer → up to 5 apps [{ appId, name }] (DLC, bundles and videos left out).
export function parseStoreSearch(json) {
  if (!json || !Array.isArray(json.items)) return null;
  return json.items.filter(i => i && i.type === 'app' && Number.isInteger(i.id) && i.id > 0 && typeof i.name === 'string')
    .slice(0, 5).map(i => ({ appId: i.id, name: i.name }));
}

export function parseIds(param) {
  const ids = [...new Set(String(param || '').split(',').map(Number).filter(n => Number.isInteger(n) && n > 0))];
  return ids.slice(0, MAX_IDS);
}

// Ukrainian fan translations among Steam guides and Workshop items
// (IPublishedFileService/QueryFiles, ranked by text search). A few searches
// per game, a constant number per request (free plan: 50 subrequests).
export const UA_SEARCHES = [
  { text: 'українізатор', language: LANG_UKRAINIAN },
  { text: 'українська', language: LANG_UKRAINIAN },
  { text: 'ukrainian', language: 0 },
];
export const UA_FILETYPES = [0, 10];   // Workshop items, all guides
export const UA_MAX = 10;

export const uaSearchUrls = (key, appId) => UA_SEARCHES.flatMap(({ text, language }) => UA_FILETYPES.map(filetype =>
  `${API}/IPublishedFileService/QueryFiles/v1/?key=${encodeURIComponent(key)}&query_type=12&cursor=*&numperpage=20` +
  `&appid=${appId}&filetype=${filetype}&language=${language}&search_text=${encodeURIComponent(text)}` +
  '&return_short_description=true&return_vote_data=true'));

// Text search also matches unrelated files (e.g. hero guides written in
// Ukrainian), so a file counts only if it is about a translation: it says
// "українізатор", or it says Ukrainian AND translation / localization.
const UA_FIX_RE = /українізатор|ukrainizer|ukrainization/i;
const UA_LANG_RE = /укр|ukrain|(?:^|[^a-z])ua(?:[^a-z]|$)/i;
const UA_TR_RE = /локаліз|локализ|переклад|перевод|translat|locali[sz]|субтитр|subtitle|озвуч|дубляж|dub|мовн|language/i;
export function isUaTranslation(title, desc = '') {
  const t = String(title || ''), d = String(desc || '');
  if (UA_FIX_RE.test(t) || UA_FIX_RE.test(d)) return true;
  return UA_LANG_RE.test(t) && (UA_TR_RE.test(t) || UA_TR_RE.test(d));
}
const GUIDE_TYPES = [9, 10];   // EWorkshopFileType WebGuide, IntegratedGuide

export function parseUaFiles(answers, appId) {
  const seen = new Map();
  for (const json of answers) {
    for (const f of json?.response?.publishedfiledetails || []) {
      const id = String(f?.publishedfileid || '');
      if (!/^\d{1,20}$/.test(id) || seen.has(id)) continue;
      if (f.result !== undefined && f.result !== 1) continue;
      if (f.consumer_appid && f.consumer_appid !== appId) continue;
      const title = String(f.title || '').trim();
      if (!title || !isUaTranslation(title, f.short_description)) continue;
      seen.set(id, {
        id,
        title: title.slice(0, 200),
        kind: GUIDE_TYPES.includes(f.file_type) ? 'guide' : 'workshop',
        url: `https://steamcommunity.com/sharedfiles/filedetails/?id=${id}`,
        rank: (f.lifetime_subscriptions | 0) + (f.subscriptions | 0) + (f.favorited | 0) + (f.vote_data?.votes_up | 0),
        updated: (f.time_updated | 0) * 1000,
      });
    }
  }
  return [...seen.values()].sort((a, b) => b.rank - a.rank).slice(0, UA_MAX).map(({ rank, ...rest }) => rest);
}

// KULI (kuli.com.ua, catalog of Ukrainian game localizations) publishes its
// list as a Steam curator. Its recommendations come from the Steam store's
// curator page in pages of 100: HTML inside JSON, parsed here.
export const KULI_CURATOR = 44691570;
export const KULI_PAGE = 100;
export const KULI_MAX_PAGES = 30;   // ~3000 games; stays under 50 subrequests
export const curatorPageUrl = (curator, start) =>
  `https://store.steampowered.com/curator/${curator}/ajaxgetfilteredrecommendations/` +
  `?query=&start=${start}&count=${KULI_PAGE}&tagids=&sort=recent&types=0&l=ukrainian`;
export const kuliPageUrl = start => curatorPageUrl(KULI_CURATOR, start);

// Curators the person trusts to warn about games by Russian developers
// (a "not recommended" review from any of them flags the game):
// Український Гік, Sho Po Razraby?, Sich vol.3. Same list in js/ru.js.
export const RU_CURATORS = [43029389, 44983949, 45525669];
// One curator per request: 1 cache.match + up to 45 pages + 1 cache.put < 50 subrequests.
export const RU_MAX_PAGES = 45;
export const RU_TEXT_MAX = 160;
// { [appId]: text } for the curator's "not recommended" reviews.
export function ruMap(recs) {
  const map = {};
  for (const r of recs) if (r.verdict === 'not_recommended') map[r.appId] = r.text.slice(0, RU_TEXT_MAX);
  return map;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
const decode = s => s.replace(/&(#\d+|#x[\da-f]+|\w+);/gi, (m, e) => {
  if (ENTITIES[e.toLowerCase()]) return ENTITIES[e.toLowerCase()];
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
  return m;
});
const textOf = html => decode(String(html).replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();

// The "read more" link of a review goes through Steam's link filter.
function outLink(href) {
  let url = decode(href || '');
  try {
    const u = new URL(url);
    if (u.hostname === 'steamcommunity.com' && u.pathname.startsWith('/linkfilter')) url = u.searchParams.get('u') || u.searchParams.get('url') || '';
    const v = new URL(url);
    return v.protocol === 'https:' || v.protocol === 'http:' ? v.href : '';
  } catch { return ''; }
}

// A fan (unofficial) translation, not an official one or a warning.
const KULI_FAN_RE = /українізатор|неофіційн|фанатськ|машинн|unofficial|fan translation/i;

// Any curator's page of recommendations (KULI, the RU-warning curators).
export function parseCuratorPage(json) {
  if (!json || !json.success || typeof json.results_html !== 'string') return null;
  const out = [];
  for (const block of json.results_html.split(/<div[^>]*class="recommendation"[^>]*>/).slice(1)) {
    const appId = Number(block.match(/data-ds-appid="(\d+)"/)?.[1]);
    if (!Number.isInteger(appId) || appId <= 0) continue;
    const verdict = block.match(/class=['"]color_(\w+)['"]/)?.[1] || '';
    const text = textOf(block.match(/class="recommendation_desc">([\s\S]*?)<\/div>/)?.[1] || '');
    const url = outLink(block.match(/class="recommendation_readmore">\s*<a[^>]*href="([^"]*)"/)?.[1]);
    out.push({ appId, verdict, text: text.slice(0, 300), url });
  }
  return { total: Number(json.total_count) || 0, recs: out };
}

export const parseKuliPage = parseCuratorPage;

// { [appId]: { text, url } } for fan translations only.
export function kuliFanMap(recs) {
  const map = {};
  for (const r of recs) {
    if (r.verdict === 'not_recommended' || !KULI_FAN_RE.test(r.text)) continue;
    map[r.appId] = { text: r.text, url: r.url };
  }
  return map;
}

// CORS: only the app's own origins may read the answers.
export function allowedOrigin(origin, list) {
  const allowed = String(list || '').split(',').map(s => s.trim()).filter(Boolean);
  return allowed.includes(origin) ? origin : '';
}
