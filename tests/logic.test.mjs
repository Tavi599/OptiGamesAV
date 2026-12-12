import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampScore, toggleHalf, fmtScore, steamAppIdFrom, safeUrl, sanitize, mergeEntry, coverUrls,
  entryId, makeBackup, readBackup, lbkSearchUrl } from '../js/logic.js';

test('clampScore keeps 1..10 in steps of 0.5', () => {
  assert.equal(clampScore(7), 7);
  assert.equal(clampScore(7.5), 7.5);
  assert.equal(clampScore(7.3), 7.5);
  assert.equal(clampScore(7.2), 7);
  assert.equal(clampScore(11), 10);
  assert.equal(clampScore(0.5), 1);
  assert.equal(clampScore(0), null);
  assert.equal(clampScore(null), null);
  assert.equal(clampScore('abc'), null);
});

test('toggleHalf adds and removes half a point, never above 10', () => {
  assert.equal(toggleHalf(8), 8.5);
  assert.equal(toggleHalf(8.5), 8);
  assert.equal(toggleHalf(10), 10);
  assert.equal(toggleHalf(null), null);
});

test('fmtScore uses a decimal comma in Ukrainian', () => {
  assert.equal(fmtScore(9, 'uk'), '9');
  assert.equal(fmtScore(9.5, 'uk'), '9,5');
  assert.equal(fmtScore(9.5, 'en'), '9.5');
  assert.equal(fmtScore(null), '');
});

test('steamAppIdFrom understands ids and store links', () => {
  assert.equal(steamAppIdFrom('620'), 620);
  assert.equal(steamAppIdFrom('https://store.steampowered.com/app/620/Portal_2/'), 620);
  assert.equal(steamAppIdFrom('steam://store/1145360'), 1145360);
  assert.equal(steamAppIdFrom('https://steamdb.info/app/570/'), 570);
  assert.equal(steamAppIdFrom('Portal 2'), null);
  assert.equal(steamAppIdFrom(''), null);
});

test('safeUrl allows only http(s)', () => {
  assert.equal(safeUrl('javascript:alert(1)'), '');
  assert.equal(safeUrl('example.com/x'), 'https://example.com/x');
  assert.equal(safeUrl('https://a.b/c'), 'https://a.b/c');
});

test('sanitize normalises an entry and drops junk', () => {
  const e = sanitize({ id: 'steam:620', title: '  Portal 2 ', score: 9.3, status: 'weird', genres: ['puzzle', 'nope', 'puzzle'],
    deckLiked: 'yes', uaOfficial: true, coverUrl: 'javascript:x', extra: 1, updated: 5 });
  assert.equal(e.title, 'Portal 2');
  assert.equal(e.source, 'steam');
  assert.equal(e.steamAppId, 620);
  assert.equal(e.score, 9.5);
  assert.equal(e.status, 'planned');
  assert.deepEqual(e.genres, ['puzzle']);
  assert.equal(e.deckLiked, false);
  assert.equal(e.uaOfficial, true);
  assert.equal(e.coverUrl, '');
  assert.equal('extra' in e, false);
  assert.equal(sanitize({ id: 'bad id', title: 'x' }), null);
  assert.equal(sanitize({ id: 'custom:abcd', title: '' }), null);
  assert.deepEqual(sanitize({ id: 'custom:abcd', deleted: true, updated: 3 }), { id: 'custom:abcd', deleted: true, updated: 3 });
});

test('mergeEntry: newer wins, a tie goes to the incoming copy', () => {
  const a = { id: 'x', updated: 1 }, b = { id: 'x', updated: 2 }, c = { id: 'x', updated: 2, n: 1 };
  assert.equal(mergeEntry(a, b), b);
  assert.equal(mergeEntry(b, a), b);
  assert.equal(mergeEntry(b, c), c);
  assert.equal(mergeEntry(undefined, a), a);
});

test('covers: own link first, then Steam tall art, then header', () => {
  const urls = coverUrls({ steamAppId: 620, coverUrl: 'https://x.y/c.jpg' });
  assert.equal(urls.length, 3);
  assert.equal(urls[0], 'https://x.y/c.jpg');
  assert.match(urls[1], /620\/library_600x900\.jpg$/);
  assert.match(urls[2], /620\/header\.jpg$/);
  assert.deepEqual(coverUrls({}), []);
});

test('entryId: Steam games get a stable id', () => {
  assert.equal(entryId({ source: 'steam', steamAppId: 620 }), 'steam:620');
  assert.match(entryId({ source: 'epic' }), /^custom:[a-z0-9]{4,40}$/);
});

test('backup round trip', () => {
  const entry = sanitize({ id: 'steam:620', title: 'Portal 2', score: 10, updated: 1 });
  assert.deepEqual(readBackup(JSON.parse(JSON.stringify(makeBackup([entry], 7)))), [entry]);
  assert.equal(readBackup({ entries: [] }), null);
});

test('lbkSearchUrl searches LBK Launcher site by title', () => {
  assert.equal(lbkSearchUrl(''), '');
  assert.equal(lbkSearchUrl('  '), '');
  const u = new URL(lbkSearchUrl('Alien: Isolation & Co'));
  assert.equal(u.hostname, 'www.google.com');
  assert.equal(u.searchParams.get('q'), 'site:lbklauncher.com Alien: Isolation & Co');
});

test('covers: hashed Steam picture path from store data comes after own link', () => {
  const e = sanitize({ id: 'steam:2988580', title: 'Y0', steamAppId: 2988580, steam: { cover: 'steam/apps/2988580/ab12/library_600x900.jpg?t=17', header: '../x.jpg' } });
  assert.equal(e.steam.header, '');
  const urls = coverUrls(e);
  assert.equal(urls[0], 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2988580/ab12/library_600x900.jpg?t=17');
  assert.equal(sanitize({ id: 'steam:1', title: 'Old', steam: {} }).steam.cover, undefined);
});

test('mergeEntry: newer edit wins, fresher Steam data is kept from the other copy', () => {
  const edited = sanitize({ id: 'steam:620', title: 'P', favorite: true, playtimeMinutes: 10, steam: { cover: '' }, metaAt: 100, updated: 500 });
  const synced = sanitize({ id: 'steam:620', title: 'P', playtimeMinutes: 90, steam: { cover: 'steam/apps/620/a/c.jpg' }, metaAt: 900, updated: 0 });
  for (const m of [mergeEntry(edited, synced), mergeEntry(synced, edited)]) {
    assert.equal(m.favorite, true);
    assert.equal(m.playtimeMinutes, 90);
    assert.equal(m.steam.cover, 'steam/apps/620/a/c.jpg');
  }
  assert.equal(mergeEntry(edited, { id: 'steam:620', deleted: true, updated: 600 }).deleted, true);
});
