import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseProfile, parseItems, parseOwned, mergeRecent, parseVanity, parseIds, allowedOrigin, itemsUrl, TAG_GENRES } from '../worker/steam-core.mjs';
import { GENRES } from '../js/schema.js';

const fixture = name => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

test('parseProfile understands links, ids and custom names', () => {
  assert.deepEqual(parseProfile('https://steamcommunity.com/profiles/76561198297845645/'), { steamId: '76561198297845645' });
  assert.deepEqual(parseProfile('76561198297845645'), { steamId: '76561198297845645' });
  assert.deepEqual(parseProfile('https://steamcommunity.com/id/gabelogannewell/'), { vanity: 'gabelogannewell' });
  assert.deepEqual(parseProfile('gabelogannewell'), { vanity: 'gabelogannewell' });
  assert.equal(parseProfile('https://example.com/x y'), null);
  assert.equal(parseProfile(''), null);
});

test('parseItems: genres from top tags, Deck, reviews, Ukrainian', () => {
  const items = parseItems(fixture('getitems.json'));
  assert.deepEqual(Object.keys(items).map(Number), [1145360, 1643320]);
  const hades = items[1145360];
  assert.deepEqual(hades.genres, ['roguelike', 'indie', 'action', 'story']);
  assert.equal(hades.deck, 3);
  assert.equal(hades.reviewPercent, 97);
  assert.equal(hades.reviewScore, 9);
  assert.equal(hades.uaOfficial, false);
  assert.deepEqual(hades.developers, ['Supergiant Games']);
  const stalker = items[1643320];
  assert.equal(stalker.uaOfficial, true);
  assert.equal(stalker.uaAudio, true);
  assert.equal(stalker.deck, 2);
  assert.deepEqual(stalker.genres, ['openWorld', 'shooter', 'survival']);
});

test('parseOwned and parseVanity', () => {
  const games = parseOwned({ response: { game_count: 1, games: [{ appid: 620, name: 'Portal 2', playtime_forever: 900, rtime_last_played: 1700000000 }] } });
  assert.deepEqual(games, [{ appId: 620, name: 'Portal 2', playtimeMinutes: 900, lastPlayed: 1700000000000 }]);
  assert.deepEqual(parseOwned({ response: { games: [{ appid: 1, name: 'X', playtime_forever: 90, playtime_2weeks: 30 }] } })[0].recentMinutes, 30);
  assert.equal(parseOwned({ response: {} }), null);
  assert.equal(parseVanity({ response: { success: 1, steamid: '76561197960287930' } }), '76561197960287930');
  assert.equal(parseVanity({ response: { success: 42 } }), null);
});

test('ids, CORS and URL helpers', () => {
  assert.deepEqual(parseIds('620,620,abc,-1,1145360'), [620, 1145360]);
  assert.equal(allowedOrigin('https://tavi599.github.io', 'https://tavi599.github.io,http://localhost:8765'), 'https://tavi599.github.io');
  assert.equal(allowedOrigin('https://evil.example', 'https://tavi599.github.io'), '');
  assert.match(itemsUrl([620]), /IStoreBrowseService\/GetItems/);
});

test('every mapped Steam tag points to a known genre', () => {
  for (const g of Object.values(TAG_GENRES)) assert.ok(GENRES.includes(g), g);
});

test('worker/dist/worker.js is up to date (run node tools/bundle-worker.mjs)', async () => {
  const { bundle } = await import('../tools/bundle-worker.mjs');
  assert.equal(readFileSync(new URL('../worker/dist/worker.js', import.meta.url), 'utf8'), bundle());
});

test('mergeRecent adds played free games that GetOwnedGames left out', () => {
  const owned = [{ appId: 620, name: 'Portal 2', playtimeMinutes: 900, lastPlayed: 1 }];
  const recent = { response: { total_count: 2, games: [
    { appid: 620, name: 'Portal 2', playtime_2weeks: 5, playtime_forever: 905 },
    { appid: 570, name: 'Dota 2', playtime_2weeks: 300, playtime_forever: 50000 },
  ] } };
  const out = mergeRecent(owned, recent, 1234);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], owned[0]);
  assert.deepEqual(out[1], { appId: 570, name: 'Dota 2', playtimeMinutes: 50000, lastPlayed: 1234, recentMinutes: 300, recent: true });
  assert.equal(mergeRecent(owned, null, 1), owned);
});

test('assetPath: builds the real picture path, rejects odd ones', async () => {
  const { assetPath } = await import('../worker/steam-core.mjs');
  const a = { asset_url_format: 'steam/apps/2988580/${FILENAME}?t=1733', library_capsule: 'f00d/library_600x900.jpg', header: 'header.jpg' };
  assert.equal(assetPath(a, 'library_capsule'), 'steam/apps/2988580/f00d/library_600x900.jpg?t=1733');
  assert.equal(assetPath(a, 'header'), 'steam/apps/2988580/header.jpg?t=1733');
  assert.equal(assetPath(a, 'hero'), '');
  assert.equal(assetPath({ asset_url_format: 'https://evil/${FILENAME}', header: 'a.jpg' }, 'header'), '');
});
