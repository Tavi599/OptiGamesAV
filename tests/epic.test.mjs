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
