// Steam family library: token handling, proxy parsing and the sync plan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planFamilySync, planSync, tokenFromInput, tokenInfo, DAY } from '../js/steamsync.js';
import { tokenInfo as workerTokenInfo, parseFamilyGroup, parseSharedApps, sharedAppsUrl, parseLastPlayed, withOwnPlaytime } from '../worker/steam-core.mjs';
import { visibleGames, familyCounts } from '../js/filters.js';
import { sanitize } from '../js/logic.js';

const NOW = Date.UTC(2026, 11, 12);
const ME = '76561198297845645';
const b64url = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = `${b64url({ typ: 'JWT', alg: 'EdDSA' })}.${b64url({ iss: 'r:x', sub: ME, aud: ['web:store'], exp: 1765600000 })}.c2ln-na_ture`;

test('token: the whole Steam answer or the bare token is accepted', () => {
  const page = `{"success":1,"data":{"webapi_token":"${TOKEN}","other":1}}`;
  assert.equal(tokenFromInput(page), TOKEN);
  assert.equal(tokenFromInput(`  ${TOKEN}\n`), TOKEN);
  assert.equal(tokenFromInput(`${ME}%7C%7C${TOKEN}`), TOKEN);
  assert.equal(tokenFromInput(`${ME}||${TOKEN}`), TOKEN);
  assert.equal(tokenFromInput('hello'), '');
  // Real Steam tokens: header with spaces → "eyAi…", not "eyJ…".
  const steamHeader = Buffer.from('{ "typ": "JWT", "alg": "EdDSA" }').toString('base64url');
  const real = `${steamHeader}.${b64url({ iss: 'r:0F', sub: ME, aud: ['web:store'], exp: 1765600000 })}.c2lnbmF0dXJlLXNpZ25hdHVyZQ`;
  assert.ok(real.startsWith('eyAi'));
  assert.equal(tokenFromInput(`${ME}%7C%7C${real}`), real);
  assert.equal(tokenFromInput(`steamLoginSecure\t${ME}%7C%7C${real}\tstore.steampowered.com`), real);
  assert.deepEqual(tokenInfo(real), { steamId: ME, exp: 1765600000 * 1000 });
  assert.equal(tokenFromInput('{"success":1,"data":{}}'), '');
});

test('token: page and proxy read the same steamId and expiry', () => {
  const info = { steamId: ME, exp: 1765600000 * 1000 };
  assert.deepEqual(tokenInfo(TOKEN), info);
  assert.deepEqual(workerTokenInfo(TOKEN), info);
  assert.equal(tokenInfo('a.b.c'), null);
  assert.equal(tokenInfo(`x.${b64url({ sub: '123' })}.y`), null);
});

test('proxy: family group and shared apps without own, excluded and non-game apps', () => {
  assert.deepEqual(parseFamilyGroup({ response: { family_groupid: '12345', family_group: { name: 'Home' } } }), { groupId: '12345', name: 'Home' });
  assert.equal(parseFamilyGroup({ response: { is_not_member_of_any_group: true } }), null);
  assert.equal(parseFamilyGroup({ response: {} }), null);
  const json = { response: { owner_steamid: ME, apps: [
    { appid: 1091500, name: 'Cyberpunk 2077', owner_steamids: ['76561198000000001'], rt_playtime: 0, rt_last_played: 0, app_type: 1 },
    { appid: 990080, name: 'Hogwarts Legacy', owner_steamids: ['76561198000000001', '76561198000000002'], rt_playtime: 125, rt_last_played: 1765000000, app_type: 1 },
    { appid: 620, name: 'Portal 2', owner_steamids: [ME, '76561198000000001'], app_type: 1 },
    { appid: 5, name: 'Excluded', owner_steamids: ['76561198000000001'], exclude_reason: 2, app_type: 1 },
    { appid: 6, name: 'Soundtrack', owner_steamids: ['76561198000000001'], app_type: 4 },
  ] } };
  assert.deepEqual(parseSharedApps(json, ME), [
    { appId: 1091500, name: 'Cyberpunk 2077', playtimeMinutes: 0, lastPlayed: 0 },
    { appId: 990080, name: 'Hogwarts Legacy', playtimeMinutes: 125, lastPlayed: 1765000000 * 1000 },
  ]);
  assert.equal(parseSharedApps({ response: {} }, ME), null);
  assert.ok(sharedAppsUrl('t', '1', ME).includes('include_own=1'));
});

const shared = [
  { appId: 1091500, name: 'Cyberpunk 2077', playtimeMinutes: 0, lastPlayed: 0 },
  { appId: 990080, name: 'Hogwarts Legacy', playtimeMinutes: 600, lastPlayed: NOW - 5 * DAY },
  { appId: 570, name: 'Recently played family game', playtimeMinutes: 90, lastPlayed: NOW },
  { appId: 620, name: 'Manually added', playtimeMinutes: 0, lastPlayed: 0 },
  { appId: 999, name: 'Deleted', playtimeMinutes: 0, lastPlayed: 0 },
];

test('planFamilySync: new family games are marked family, 0 h → considering', () => {
  const entries = [
    sanitize({ id: 'steam:999', deleted: true, updated: 1 }),
    sanitize({ id: 'steam:620', title: 'Portal 2', status: 'playing', updated: 1 }),
  ];
  const { add } = planFamilySync(entries, shared, {}, NOW, new Set([620]));
  const byId = Object.fromEntries(add.map(a => [a.id, a]));
  assert.deepEqual(Object.keys(byId).sort(), ['steam:1091500', 'steam:570', 'steam:990080']);
  assert.equal(byId['steam:1091500'].family, true);
  assert.equal(byId['steam:1091500'].status, 'considering');
  assert.equal(byId['steam:990080'].status, 'playing');
  assert.ok(add.every(a => a.statusAuto));
});

test('planFamilySync: never takes over the person\'s own game; moves a recent-only one', () => {
  const entries = [
    sanitize({ id: 'steam:620', title: 'Portal 2', status: 'playing', playtimeMinutes: 900, updated: 1 }),
    sanitize({ id: 'steam:570', title: 'X', status: 'playing', statusAuto: true, playtimeMinutes: 90, lastPlayed: NOW, updated: 1 }),
  ];
  const { meta } = planFamilySync(entries, shared, {}, NOW, new Set([620]));
  assert.deepEqual(meta.find(m => m.id === 'steam:570').patch, { family: true });
  assert.ok(!meta.some(m => m.id === 'steam:620'));
  // Without a fresh own list nothing is moved.
  assert.ok(!planFamilySync(entries, shared, {}, NOW, null).meta.some(m => m.id === 'steam:570'));
});

test('planFamilySync: hand-picked status, score and favourite are never touched', () => {
  const entries = [sanitize({ id: 'steam:1091500', title: 'Cyberpunk 2077', family: true, status: 'planned', statusAuto: false, favorite: true, score: 8, updated: 1 })];
  const { meta } = planFamilySync(entries, [{ appId: 1091500, name: 'Cyberpunk 2077', playtimeMinutes: 300, lastPlayed: NOW - 200 * DAY }], {}, NOW);
  assert.deepEqual(meta, [{ id: 'steam:1091500', patch: { playtimeMinutes: 300, lastPlayed: NOW - 200 * DAY } }]);
});

test('planSync: a bought family game becomes the person\'s own', () => {
  const entries = [sanitize({ id: 'steam:1091500', title: 'Cyberpunk 2077', family: true, status: 'considering', statusAuto: true, updated: 1 })];
  const { meta } = planSync(entries, [{ appId: 1091500, name: 'Cyberpunk 2077', playtimeMinutes: 0, lastPlayed: 0 }], {}, NOW);
  assert.deepEqual(meta[0].patch, { family: false, status: 'planned' });
  // …but a recent-only hit (may be the family copy) keeps it in the family.
  const recent = planSync(entries, [{ appId: 1091500, name: 'C', playtimeMinutes: 30, lastPlayed: NOW, recent: true }], {}, NOW);
  assert.equal(recent.meta[0].patch.family, undefined);
});

test('filters: family games are hidden by default, shown with "+ family" or alone', () => {
  const list = [
    { id: 'steam:1', title: 'Own', status: 'playing' },
    { id: 'steam:2', title: 'Family', status: 'considering', family: true },
  ].map(sanitize);
  const names = view => visibleGames(list, view).map(e => e.title).sort();
  assert.deepEqual(names({}), ['Own']);
  assert.deepEqual(names({ family: 'with' }), ['Family', 'Own']);
  assert.deepEqual(names({ family: 'only' }), ['Family']);
  assert.deepEqual(familyCounts(list, {}), { hide: 1, with: 2, only: 1 });
  assert.deepEqual(familyCounts(list, { status: 'playing' }), { hide: 1, with: 1, only: 0 });
});

test('family hours are the person\'s own: never started → 0 h → considering', () => {
  const shared = [
    { appId: 1091500, name: 'Cyberpunk 2077', playtimeMinutes: 5000, lastPlayed: NOW - DAY },
    { appId: 990080, name: 'Hogwarts Legacy', playtimeMinutes: 9000, lastPlayed: NOW - DAY },
  ];
  const played = parseLastPlayed({ response: { games: [{ appid: 990080, playtime_forever: 120, last_playtime: Math.floor((NOW - 2 * DAY) / 1000) }] } });
  const games = withOwnPlaytime(shared, played);
  assert.deepEqual(games[0], { appId: 1091500, name: 'Cyberpunk 2077', playtimeMinutes: 0, lastPlayed: 0, ownHours: true });
  assert.equal(games[1].playtimeMinutes, 120);
  assert.equal(withOwnPlaytime(shared, null), shared);
  // An entry imported earlier with the owner's hours goes back to 0 h and «На розгляді».
  const entries = [sanitize({ id: 'steam:1091500', title: 'Cyberpunk 2077', family: true, status: 'playing', statusAuto: true, playtimeMinutes: 5000, lastPlayed: NOW - DAY, updated: 0 })];
  const { meta } = planFamilySync(entries, games, {}, NOW);
  assert.deepEqual(meta.find(m => m.id === 'steam:1091500').patch, { playtimeMinutes: 0, lastPlayed: 0, status: 'considering' });
});
