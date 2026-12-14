import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEpicFiles, planEpicImport, epicEntryId, titleKey, epicStoreUrl } from '../js/epic.js';
import { sanitize, mergeEntry } from '../js/logic.js';
import { visibleGames, shelfCounts, entryShelves, viewShelves, toggleShelf, showStoreBadges } from '../js/filters.js';

// Shape of Heroic's store_cache/legendary_library.json (electron-store file).
const heroic = JSON.stringify({
  library: [
    { app_name: '9d2d0eb64d5c44529cece33fe2a46482', title: 'Control Ultimate Edition', runner: 'legendary',
      art_cover: 'https://cdn1.epicgames.com/wide.jpg', art_square: 'https://cdn1.epicgames.com/tall.jpg', install: { is_dlc: false } },
    { app_name: 'Kinglet', title: 'Hades', runner: 'legendary', art_cover: 'fallback', art_square: 'fallback', install: {} },
    { app_name: 'SomeDlc', title: 'Hades Soundtrack', runner: 'legendary', install: { is_dlc: true } },
    { app_name: 'gog-1', title: 'GOG game', runner: 'gog' },
  ],
  __timestamp: { library: 'Sat Dec 13 2026' },
});
// Shape of `legendary list --json`.
const legendary = JSON.stringify([
  { app_name: 'Sugar', app_title: 'Alan Wake', metadata: { categories: [{ path: 'games' }],
    keyImages: [{ type: 'DieselGameBox', url: 'https://cdn1.epicgames.com/aw-wide.jpg' }, { type: 'DieselGameBoxTall', url: 'https://cdn1.epicgames.com/aw-tall.jpg' }] } },
  { app_name: 'UE', app_title: 'Unreal Engine', metadata: { categories: [{ path: 'applications' }] } },
  { app_name: 'AwDlc', app_title: 'Alan Wake DLC', metadata: { mainGameItem: { id: 'x' } } },
]);

test('parseEpicFiles reads Heroic and Legendary, skips DLC, other stores and apps', () => {
  const { games, bad } = parseEpicFiles([heroic, legendary, '{"foo":1}', 'not json']);
  assert.equal(bad, 2);
  assert.deepEqual(games.map(g => g.title), ['Control Ultimate Edition', 'Hades', 'Alan Wake']);
  assert.equal(games[0].cover, 'https://cdn1.epicgames.com/tall.jpg');
  assert.equal(games[1].cover, '');
  assert.equal(games[2].cover, 'https://cdn1.epicgames.com/aw-tall.jpg');
});

test('parseEpicFiles reads single Legendary metadata files and drops unsafe covers', () => {
  const one = JSON.stringify({ app_name: 'Kinglet', app_title: 'Hades', metadata: { keyImages: [{ type: 'DieselGameBoxTall', url: 'javascript:alert(1)' }] } });
  const { games } = parseEpicFiles([one, one]);
  assert.equal(games.length, 1);
  assert.equal(games[0].cover, '');
});

test('epicEntryId is stable and passes sanitize', () => {
  const id = epicEntryId('9d2d0eb64d5c44529cece33fe2a46482');
  assert.equal(id, 'custom:epic9d2d0eb64d5c44529cece33fe2a46482');
  assert.equal(epicEntryId('Kinglet'), 'custom:epickinglet');
  assert.ok(sanitize({ id, title: 'X', source: 'epic' }));
  assert.equal(epicEntryId(''), '');
});

test('titleKey ignores case, marks and edition names', () => {
  assert.equal(titleKey('Control Ultimate Edition'), titleKey('Control'));
  assert.equal(titleKey('The Witcher® 3: Wild Hunt – Game of the Year Edition'), titleKey('The Witcher 3: Wild Hunt'));
  assert.equal(titleKey('DEATH STRANDING DIRECTOR’S CUT') === titleKey('Death Stranding'), false);
  assert.notEqual(titleKey('Alan Wake'), titleKey('Alan Wake 2'));
});

test('planEpicImport adds new games, marks Steam twins, skips deleted ones', () => {
  const { games } = parseEpicFiles([heroic, legendary]);
  const entries = [
    sanitize({ id: 'steam:870780', title: 'Control', source: 'steam', score: 9, updated: 5 }),
    { id: 'custom:epicsugar', deleted: true, updated: 7 },
  ];
  const plan = planEpicImport(entries, games);
  assert.deepEqual(plan.add.map(a => a.title), ['Hades']);
  assert.equal(plan.add[0].source, 'epic');
  assert.equal(plan.add[0].epicApp, 'Kinglet');
  assert.equal(plan.add[0].id, 'custom:epickinglet');
  assert.deepEqual(plan.meta, [{ id: 'steam:870780', patch: { epicApp: '9d2d0eb64d5c44529cece33fe2a46482' } }]);
  assert.equal(plan.dupes, 1);
  assert.equal(plan.known, 1);
  assert.equal(sanitize(plan.add[0]).epicApp, 'Kinglet');
  // Second run: the twin is marked, nothing new.
  const twin = sanitize({ ...entries[0], epicApp: '9d2d0eb64d5c44529cece33fe2a46482' });
  const again = planEpicImport([twin, entries[1], sanitize({ ...plan.add[0], updated: 0 })], games);
  assert.deepEqual([again.add, again.meta, again.remove], [[], [], []]);
  assert.equal(again.known, 3);
});

test('re-import never touches what the person set, only fills a missing cover', () => {
  const mine = sanitize({ id: 'custom:epickinglet', epicApp: 'Kinglet', title: 'Hades (mine)', source: 'epic', score: 10, status: 'playing', note: 'n', updated: 9 });
  const plan = planEpicImport([mine], [{ appName: 'Kinglet', title: 'Hades', cover: 'https://cdn1.epicgames.com/h.jpg' }]);
  assert.deepEqual(plan.add, []);
  assert.deepEqual(plan.meta, [{ id: 'custom:epickinglet', patch: { coverUrl: 'https://cdn1.epicgames.com/h.jpg' } }]);
  const again = planEpicImport([{ ...mine, coverUrl: 'https://x/y.jpg' }], [{ appName: 'Kinglet', title: 'Hades', cover: 'https://cdn1.epicgames.com/h.jpg' }]);
  assert.deepEqual(again.meta, []);
});

test('an untouched Epic card folds into a Steam twin that came later; an edited one stays', () => {
  const epic = sanitize({ id: 'custom:epickinglet', epicApp: 'Kinglet', title: 'Hades', source: 'epic', updated: 0 });
  const steam = sanitize({ id: 'steam:1145360', title: 'Hades', source: 'steam', updated: 0 });
  const g = [{ appName: 'Kinglet', title: 'Hades', cover: '' }];
  const plan = planEpicImport([epic, steam], g);
  assert.deepEqual(plan.meta, [{ id: 'steam:1145360', patch: { epicApp: 'Kinglet' } }]);
  assert.deepEqual(plan.remove, ['custom:epickinglet']);
  const kept = planEpicImport([{ ...epic, updated: 5 }, steam], g);
  assert.deepEqual(kept.remove, []);
});

test('the same game twice in one import is one card', () => {
  const plan = planEpicImport([], [{ appName: 'A', title: 'Game' }, { appName: 'B', title: 'GAME™' }]);
  assert.equal(plan.add.length, 1);
  assert.equal(plan.dupes, 1);
});

test('shelves: Epic apart from Steam, a game on both stores sits on both', () => {
  const list = [
    { id: 'steam:1', title: 'S', source: 'steam' },
    { id: 'steam:2', title: 'Both', source: 'steam', epicApp: 'Both1' },
    { id: 'custom:epicx1', title: 'E', source: 'epic', epicApp: 'x1' },
    { id: 'custom:abcd1', title: 'O', source: 'other' },
    { id: 'steam:3', title: 'F', family: true },
  ].map(sanitize);
  const names = view => visibleGames(list, { ...view, sort: 'title', dir: 1 }).map(e => e.title);
  assert.deepEqual(names({}), ['Both', 'O', 'S']);
  assert.deepEqual(names({ shelves: ['epic'] }), ['Both', 'E']);
  assert.deepEqual(names({ shelves: ['steam', 'epic'] }), ['Both', 'E', 'S']);
  assert.deepEqual(entryShelves(list[1]), ['steam', 'epic']);
  assert.deepEqual(shelfCounts(list, {}), { steam: 2, epic: 2, other: 1, family: 1 });
  assert.equal(showStoreBadges({}), false);
  assert.equal(showStoreBadges({ shelves: ['steam', 'epic'] }), true);
  assert.deepEqual(viewShelves({ family: 'with' }), ['steam', 'other', 'family']);
  assert.deepEqual(toggleShelf({}, 'epic'), ['steam', 'epic', 'other']);
  assert.deepEqual(toggleShelf({ shelves: ['epic'] }, 'epic'), ['epic']);
});

test('merge keeps Epic ownership from either copy', () => {
  const a = sanitize({ id: 'steam:2', title: 'X', updated: 1, epicApp: 'Xa' });
  const b = sanitize({ id: 'steam:2', title: 'X', updated: 9, score: 7 });
  const m = mergeEntry(a, b);
  assert.equal(m.score, 7);
  assert.equal(m.epicApp, 'Xa');
  assert.equal(mergeEntry(b, b), b);
});

test('epicStoreUrl searches the Epic store', () => {
  assert.match(epicStoreUrl('Alan Wake'), /^https:\/\/store\.epicgames\.com\/browse\?q=Alan%20Wake/);
  assert.equal(epicStoreUrl(''), '');
});

test('Epic covers load a resized copy first, the original as fallback', async () => {
  const { coverUrls, epicThumb } = await import('../js/logic.js');
  const url = 'https://cdn1.epicgames.com/offer/abc/EGS_Hades_Tall_1200x1600-1a.jpg';
  assert.deepEqual(coverUrls({ coverUrl: url }), [`${url}?resize=1&w=360&h=480&quality=medium`, url]);
  assert.equal(epicThumb('https://example.com/a.jpg'), '');
  assert.equal(epicThumb(`${url}?x=1`), '');
  assert.deepEqual(coverUrls({ coverUrl: 'https://example.com/a.jpg' }), ['https://example.com/a.jpg']);
});

test('Steam lookup: queue, exact-title match, exclusives, twins folded', async () => {
  const { steamLookupQueue, planSteamLookup, pickSteamMatch, isEpicExclusive, epicItemIds } = await import('../js/epic.js');
  const NOW = Date.UTC(2026, 11, 13);
  const list = [
    sanitize({ id: 'custom:epickinglet', epicApp: 'Kinglet', title: 'Hades', source: 'epic' }),
    sanitize({ id: 'custom:epicaw2', epicApp: 'aw2', title: 'Alan Wake 2', source: 'epic' }),
    sanitize({ id: 'custom:epiccontrol', epicApp: 'control', title: 'Control Ultimate Edition', source: 'epic' }),
    sanitize({ id: 'custom:epicdone', epicApp: 'done', title: 'Done', source: 'epic', steamAppId: 5 }),
    sanitize({ id: 'steam:870780', title: 'CONTROL', source: 'steam' }),
  ];
  const queue = steamLookupQueue(list, NOW);
  assert.deepEqual(queue.map(e => e.title), ['Hades', 'Alan Wake 2', 'Control Ultimate Edition']);
  assert.equal(pickSteamMatch('Hades', [{ appId: 9, name: 'Hades II' }, { appId: 1145360, name: 'Hades' }]), 1145360);
  const plan = planSteamLookup(list, queue, {
    Hades: [{ appId: 1145360, name: 'Hades' }],
    'Alan Wake 2': [{ appId: 108710, name: 'Alan Wake' }],
    'Control Ultimate Edition': [{ appId: 870780, name: 'Control Ultimate Edition' }],
  }, NOW);
  assert.deepEqual(plan.meta, [
    { id: 'custom:epickinglet', patch: { steamAppId: 1145360, steamLookupAt: NOW } },
    { id: 'custom:epicaw2', patch: { steamLookupAt: NOW } },
    { id: 'steam:870780', patch: { epicApp: 'control' } },
  ]);
  assert.deepEqual(plan.remove, ['custom:epiccontrol']);
  // Steam did not answer: nothing decided.
  assert.deepEqual(planSteamLookup(list, queue, { Hades: null }, NOW).meta, []);
  const aw2 = sanitize({ ...list[1], steamLookupAt: NOW });
  assert.equal(isEpicExclusive(aw2), true);
  assert.equal(isEpicExclusive(list[0]), false);
  assert.deepEqual(steamLookupQueue([aw2], NOW + 1), []);
  assert.equal(steamLookupQueue([aw2], NOW + 31 * 864e5).length, 1);
  assert.deepEqual(epicItemIds(list, NOW), [5]);
  const { extraItemIds } = await import('../js/epic.js');
  const fam = [
    { id: 'steam:7', steamAppId: 7, family: true, source: 'steam', metaAt: NOW, steam: { reviewPercent: 90 } },
    { id: 'steam:8', steamAppId: 8, family: true, source: 'steam', metaAt: NOW, steam: { released: 1 } },
    { id: 'steam:9', steamAppId: 9, source: 'steam', metaAt: 0 },
    { id: 'custom:x', steamAppId: 10, source: 'other', metaAt: 0 },
  ];
  assert.deepEqual(extraItemIds(fam, NOW), [7, 10]);
  // An Epic game found on Steam stays on the Epic shelf only.
  assert.deepEqual(entryShelves(sanitize({ ...list[0], steamAppId: 1145360 })), ['epic']);
});

test('picks: hidden gems, masterpieces, taste, minimum review', async () => {
  const { visibleGames: vg, tasteContext } = await import('../js/filters.js');
  const g = (id, title, steam, extra = {}) => sanitize({ id: `steam:${id}`, title, source: 'steam', steam, ...extra });
  const list = [
    g(1, 'Gem', { reviewPercent: 92, reviewCount: 800, tagIds: [1, 2] }),
    g(2, 'Big', { reviewPercent: 95, reviewCount: 50000, tagIds: [3] }),
    g(3, 'Meh', { reviewPercent: 60, reviewCount: 900, tagIds: [9] }),
    g(4, 'Loved', { reviewPercent: 80, reviewCount: 100, tagIds: [1, 2] }, { score: 10 }),
    g(5, 'Close', { reviewPercent: 75, reviewCount: 100, tagIds: [1, 2, 9] }),
  ];
  const names = view => vg(list, { ...view, sort: 'title', dir: 1 }).map(e => e.title);
  assert.deepEqual(names({ pick: 'gems' }), ['Gem']);
  assert.deepEqual(names({ pick: 'acclaimed' }), ['Big']);
  assert.deepEqual(names({ minReview: 90 }), ['Big', 'Gem']);
  // By scores: taste from "Loved" (score 10), tags 1, 2; Loved itself is left out.
  assert.deepEqual(names({ pick: 'likeScore' }), ['Gem']);
  assert.deepEqual(names({ pick: 'taste' }), ['Gem']);   // old saved views
  // By favourites: "Big" (favourite, tag 3) is left out; the favourite only lifts its tags, the library's tags count too.
  const favList = list.map(e => (e.title === 'Big' ? { ...e, favorite: true } : e));
  const favNames = view => vg(favList, { ...view, sort: 'title', dir: 1 }).map(e => e.title);
  assert.ok(!favNames({ pick: 'likeFav' }).includes('Big'));
  const favList2 = favList.map(e => (e.title === 'Meh' ? { ...e, steam: { ...e.steam, tagIds: [3, 9] } } : e));
  assert.deepEqual(vg(favList2, { pick: 'likeFav', sort: 'title', dir: 1 }).map(e => e.title), ['Meh']);
  const ctx = tasteContext(list);
  assert.ok(ctx.match(list[0]) > ctx.match(list[4]));
  // Loved itself has no other liked game to be like; Big lifts by its reviews.
  assert.deepEqual(vg(list, { sort: 'match', dir: -1 }).map(e => e.title).slice(0, 3), ['Gem', 'Close', 'Big']);
});

test('ranges and "below 70%": games without the value are left out', async () => {
  const { visibleGames: vg, sanitizeRanges } = await import('../js/filters.js');
  const g = (id, title, steam, extra = {}) => sanitize({ id: `steam:${id}`, title, source: 'steam', steam, ...extra });
  const list = [
    g(1, 'Old', { reviewPercent: 60, reviewCount: 500, released: Date.UTC(2012, 5, 1) }, { score: 7, playtimeMinutes: 600 }),
    g(2, 'New', { reviewPercent: 95, reviewCount: 20000, released: Date.UTC(2024, 1, 1) }, { playtimeMinutes: 0 }),
    g(3, 'NoData', null, { score: 9 }),
  ];
  const names = view => vg(list, { ...view, sort: 'title', dir: 1 }).map(e => e.title);
  assert.deepEqual(names({ minReview: -70 }), ['Old']);
  assert.deepEqual(names({ ranges: { year: [2020, null] } }), ['New']);
  assert.deepEqual(names({ ranges: { reviews: [null, 1000] } }), ['Old']);
  assert.deepEqual(names({ ranges: { review: [90, 100] } }), ['New']);
  assert.deepEqual(names({ ranges: { hours: [null, 1] } }), ['New', 'NoData']);
  assert.deepEqual(names({ ranges: { score: [8, null] } }), ['NoData']);
  assert.deepEqual(sanitizeRanges({ year: [null, null], score: ['5', 99], bad: [1, 2] }), { score: [5, 10] });
  assert.deepEqual(names({ sort: 'released', dir: -1 }).length, 3);
});

test('taste picks follow the other filters: genre narrows the taste source and the fifth', async () => {
  const { visibleGames: vg, pickCounts } = await import('../js/filters.js');
  const g = (id, title, tagIds, extra = {}) => sanitize({ id: `steam:${id}`, title, source: 'steam', steam: { tagIds, reviewPercent: 90, reviewCount: 500 }, ...extra });
  // Tag 1662 Survival → genre survival; 1667 Horror → horror.
  const list = [
    g(1, 'FavSurvival', [1662, 50], { favorite: true }),
    g(11, 'FavSurvival2', [1662, 50], { favorite: true }),
    g(12, 'FavSurvival3', [1662, 50], { favorite: true }),
    g(2, 'FavHorror', [1667, 60], { favorite: true }),
    g(3, 'Survival A', [1662, 50]),
    g(4, 'Survival B', [1662, 70]),
    g(5, 'Horror A', [1667, 60]),
  ];
  const names = view => vg(list, { ...view, sort: 'title', dir: 1 }).map(e => e.title);
  // Survival only: the taste comes from FavSurvival (1662, 50) → Survival A is closest.
  assert.deepEqual(names({ pick: 'likeFav', genres: ['survival'] }), ['Survival A']);
  // Horror has 1 favourite (< 3): the whole list's taste (mostly survival) is used.
  assert.deepEqual(names({ pick: 'likeFav', genres: ['horror'] }), ['Horror A']);
  assert.deepEqual(names({ pick: 'likeFav' }), ['Survival A']);
  const n = pickCounts(list, { genres: ['survival'] });
  assert.equal(n.likeFav, 1);
  assert.equal(n.gems, 5);   // absolute thresholds, within the genre
});

test('"show more" widens a taste pick by a fifth each step', async () => {
  const { visibleGames: vg, PICK_MORE_MAX } = await import('../js/filters.js');
  const list = [sanitize({ id: 'steam:1', title: 'Fav', favorite: true, steam: { tagIds: [1, 2, 3] } })];
  for (let i = 0; i < 10; i++) list.push(sanitize({ id: `steam:${10 + i}`, title: `G${i}`, steam: { tagIds: i < 5 ? [1, 2, 3] : [1, 90 + i, 99] } }));
  const n = more => vg(list, { pick: 'likeFav', pickMore: more }).length;
  assert.equal(PICK_MORE_MAX, 4);
  assert.ok(n(0) < n(2));
  assert.equal(n(PICK_MORE_MAX), 10);
  assert.equal(n(99), 10);
});

test('"show more" loosens hidden gems and masterpieces', async () => {
  const { visibleGames: vg, pickMoreMax } = await import('../js/filters.js');
  const g = (id, p, n) => sanitize({ id: `steam:${id}`, title: `G${id}`, steam: { reviewPercent: p, reviewCount: n } });
  const list = [g(1, 90, 1000), g(2, 82, 8000), g(3, 76, 20000), g(4, 92, 50000), g(5, 86, 6000), g(6, 81, 2500)];
  const ids = view => vg(list, { ...view, sort: 'title', dir: 1 }).map(e => e.id);
  assert.deepEqual(ids({ pick: 'gems' }), ['steam:1']);
  assert.deepEqual(ids({ pick: 'gems', pickMore: 1 }), ['steam:1', 'steam:2', 'steam:5', 'steam:6']);
  assert.deepEqual(ids({ pick: 'gems', pickMore: 2 }), ['steam:1', 'steam:2', 'steam:3', 'steam:5', 'steam:6']);
  assert.deepEqual(ids({ pick: 'acclaimed' }), ['steam:4']);
  assert.deepEqual(ids({ pick: 'acclaimed', pickMore: 2 }), ['steam:2', 'steam:4', 'steam:5', 'steam:6']);
  assert.equal(pickMoreMax('gems'), 2);
  assert.equal(pickMoreMax('all'), 0);
});

test('pickReason says why a game is in a pick', async () => {
  const { pickReason, tasteContext, DEFAULT_VIEW } = await import('../js/filters.js');
  const g = (id, title, tagIds, extra = {}) => sanitize({ id: `steam:${id}`, title, source: 'steam', steam: { tagIds, reviewPercent: 90, reviewCount: 500 }, ...extra });
  const list = [
    g(1, 'Fav One', [1662, 50], { favorite: true }),
    g(2, 'Fav Two', [1662, 51], { favorite: true }),
    g(3, 'Fav Three', [1667, 60], { favorite: true }),
    g(4, 'Candidate', [1662, 50]),
  ];
  const view = { ...DEFAULT_VIEW, pick: 'likeFav' };
  const r = pickReason(list[3], view, tasteContext(list, 'likeFav', view));
  assert.equal(r.pick, 'likeFav');
  assert.ok(r.match > 0 && r.match <= 100);
  assert.deepEqual(r.like, ['Fav One', 'Fav Two']);
  assert.ok(r.genres.includes('survival'));
  // Gems: the strictest bar the game passes.
  const gem = g(5, 'Gem', [1], { steam: { tagIds: [1], reviewPercent: 82, reviewCount: 4000 } });
  assert.deepEqual(pickReason(gem, { ...DEFAULT_VIEW, pick: 'gems', pickMore: 1 }).step, { minPercent: 80, minCount: 50, maxCount: 10000 });
  assert.equal(pickReason(gem, { ...DEFAULT_VIEW, pick: 'all' }), null);
  // Gems too say which liked games they are like.
  const gem2 = g(6, 'Gem Two', [1662, 50], { steam: { tagIds: [1662, 50], reviewPercent: 90, reviewCount: 800 } });
  const rg = pickReason(gem2, { ...DEFAULT_VIEW, pick: 'gems' }, tasteContext([...list, gem2], '', { ...DEFAULT_VIEW, pick: 'gems' }));
  assert.equal(rg.match, undefined);
  assert.deepEqual(rg.like, ['Fav One', 'Fav Two']);
  assert.ok(rg.genres.includes('survival'));
});

test('taste: own Steam games only (not family, not Epic)', async () => {
  const { tasteContext } = await import('../js/filters.js');
  const now = Date.UTC(2026, 11, 13);
  const g = (id, tagIds, extra = {}) => sanitize({ id: `steam:${id}`, title: `G${id}`, source: 'steam', steam: { tagIds }, ...extra });
  const list = [
    g(1, [10, 11], { score: 10 }),
    g(3, [30, 31], { family: true, score: 10, playtimeMinutes: 900 * 60 }),
    sanitize({ id: 'custom:epicx', title: 'Ex', source: 'epic', epicApp: 'x', score: 10, steam: { tagIds: [40, 41] } }),
  ];
  const ctx = tasteContext(list, 'likeScore', { tasteOff: ['genres', 'reviews', 'recent', 'dislike'] }, now);
  const m = tags => ctx.match({ id: 't' + tags, steam: { tagIds: tags } });
  assert.ok(m([10, 11]) > 0.9);
  assert.equal(m([30, 31]), 0);
  assert.equal(m([40, 41]), 0);
});

test('taste criteria can be switched off; the explanation lists them strongest first', async () => {
  const { tasteContext } = await import('../js/filters.js');
  const { sanitizeTasteOff } = await import('../js/taste.js');
  const now = Date.UTC(2026, 11, 13);
  const g = (id, title, tagIds, extra = {}) => sanitize({ id: `steam:${id}`, title, source: 'steam', steam: { tagIds }, ...extra });
  const list = [g(1, 'Loved', [10, 11], { score: 10 }), g(2, 'Now', [20, 21], { playtimeMinutes: 60, lastPlayed: now - 864e5 }),
    g(3, 'Bad', [30, 31], { score: 3 })];
  const ex = (off, tags) => tasteContext(list, 'likeScore', { tasteOff: off }, now).explain({ id: 'x', steam: { tagIds: tags, reviewPercent: 90, reviewCount: 100 } });
  const all = ex([], [10, 11, 20]);
  assert.deepEqual(all.parts.map(p => p.key).slice(0, 1), ['like']);
  assert.ok(all.parts.some(p => p.key === 'recent' && p.like[0] === 'Now'));
  assert.ok(all.parts.some(p => p.key === 'reviews'));
  // Only "what I play now".
  const recent = ex(['like', 'genres', 'reviews', 'dislike'], [20, 21]);
  assert.deepEqual(recent.parts.map(p => p.key), ['recent']);
  assert.ok(recent.match > 0.9);
  // Not mine: like a game scored 3 → a minus, the match goes down.
  const bad = ex(['genres', 'reviews', 'recent'], [30, 31, 10]);
  const minus = bad.parts.find(p => p.key === 'dislike');
  assert.ok(minus.value < 0);
  assert.deepEqual(minus.like, ['Bad']);
  assert.deepEqual(sanitizeTasteOff(['like', 'genres', 'recent', 'reviews', 'dislike']), []);
  assert.deepEqual(sanitizeTasteOff(['x', 'recent']), ['recent']);
});

const titles = list => list.map(e => e.title);
test('Epic release date: earliest releaseInfo date, else creationDate; kept for filters and re-import', () => {
  const file = JSON.stringify([
    { app_name: 'Fortnite1', app_title: 'Epic Only', metadata: { categories: [{ path: 'games' }], creationDate: '2017-01-01T00:00:00.000Z',
      releaseInfo: [{ dateAdded: '2019-08-20T15:00:00.000Z' }, { dateAdded: '2018-03-01T00:00:00.000Z' }] } },
    { app_name: 'Other2', app_title: 'Second', metadata: { categories: [{ path: 'games' }], creationDate: '2021-05-05T00:00:00.000Z' } },
    { app_name: 'Bad3', app_title: 'Third', metadata: { categories: [{ path: 'games' }], creationDate: 'nonsense' } },
  ]);
  const { games } = parseEpicFiles([file]);
  assert.deepEqual(games.map(g => g.released), [Date.UTC(2018, 2, 1), Date.UTC(2021, 4, 5), 0]);
  const plan = planEpicImport([], games);
  const e = sanitize(plan.add[0]);
  assert.equal(e.epicReleased, Date.UTC(2018, 2, 1));
  assert.deepEqual(titles(visibleGames(plan.add.map(sanitize), { shelves: ['epic'], years: ['unknown'], sort: 'title', dir: 1 })), ['Third']);
  assert.deepEqual(titles(visibleGames(plan.add.map(sanitize), { shelves: ['epic'], ranges: { year: [2018, 2018] }, sort: 'title', dir: 1 })), ['Epic Only']);
  // A card imported before dates existed gets its date on the next import.
  const old = sanitize({ ...plan.add[0], epicReleased: 0, updated: 5 });
  assert.deepEqual(planEpicImport([old], games.slice(0, 1)).meta, [{ id: old.id, patch: { epicReleased: Date.UTC(2018, 2, 1) } }]);
  // Steam's date wins over Epic's.
  const both = sanitize({ ...plan.add[0], steam: { released: Date.UTC(2015, 0, 1) } });
  assert.deepEqual(titles(visibleGames([both], { shelves: ['epic'], ranges: { year: [2015, 2015] } })), ['Epic Only']);
});
