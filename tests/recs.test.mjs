import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameWeight, tasteWeights, seedSets, setsParam, listedAppIds, tagMatch, rankRecs, becauseOf, sanitizeRecsView, entryFromRec, GENERIC_TAGS } from '../js/recs.js';
import { sanitize } from '../js/logic.js';

// 1695 open world, 122 RPG, 1742 story, 1716 roguelike, 4182 singleplayer (generic), 1667 horror
const game = (id, title, tagIds, extra = {}) => ({ id: `steam:${id}`, steamAppId: id, title, status: 'playing', score: null, favorite: false, playtimeMinutes: 0, steam: { tagIds }, ...extra });
const library = [
  game(1, 'Witcher', [1695, 122, 1742, 4182], { score: 10, favorite: true }),
  game(2, 'Skyrim', [1695, 122, 4182], { playtimeMinutes: 200 * 60 }),
  game(3, 'Hades', [1716, 4182], { score: 8 }),
  game(4, 'Bad Horror', [1667, 4182], { score: 3 }),
  { id: 'steam:5', deleted: true, updated: 1 },
];
const item = (appId, tagIds, extra = {}) => ({ appId, name: `Game ${appId}`, tagIds, reviewPercent: 90, reviewCount: 5000, deck: 3, released: appId, ...extra });

test('gameWeight: score, favourite and hours count; a low score is negative', () => {
  assert.equal(gameWeight({ score: 10, favorite: true }), 5);
  assert.equal(gameWeight({ playtimeMinutes: 8 * 60 }), 1);
  assert.equal(gameWeight({ playtimeMinutes: 1000 * 60 }), 2);
  assert.ok(gameWeight({ score: 3, playtimeMinutes: 100 * 60 }) < 0);
  assert.equal(gameWeight({}), 0);
});

test('tasteWeights: strongest tag = 1, generic tags count less, disliked tags negative', () => {
  const w = tasteWeights(library);
  assert.equal(Math.max(...w.values()), 1);
  assert.equal(w.get(1695), 1);
  assert.ok(w.get(1667) < 0);
  assert.ok(w.get(4182) < w.get(1742));
  assert.equal(tasteWeights([game(9, 'x', [1, 2])]).size, 0);
});

test('seedSets: pairs and singles of specific positive tags only', () => {
  const sets = seedSets(tasteWeights(library));
  assert.ok(sets.length > 0 && sets.length <= 10);
  for (const s of sets) for (const tag of s) { assert.ok(!GENERIC_TAGS.has(tag)); assert.notEqual(tag, 1667); }
  assert.deepEqual(sets[0], [122, 1695]);
  assert.equal(setsParam([[122, 1695], [1742]]), '122.1695,1742');
});

test('listedAppIds includes deleted marks', () => {
  assert.deepEqual([...listedAppIds(library)].sort(), [1, 2, 3, 4, 5]);
});

test('tagMatch prefers games like the loved ones', () => {
  const w = tasteWeights(library);
  assert.ok(tagMatch([1695, 122, 1742], w) > tagMatch([1716], w));
  assert.equal(tagMatch([1667], w), 0);
});

test('rankRecs: hides listed, hidden, weak reviews; Deck and UA filters; sorts', () => {
  const items = {
    1: item(1, [1695, 122]),                               // already in the list
    5: item(5, [1695, 122]),                               // deleted from the list
    10: item(10, [1695, 122, 1742], { deck: 2 }),
    11: item(11, [1716], { deck: 3, uaOfficial: true, released: 999 }),
    12: item(12, [1695, 122], { reviewPercent: 60 }),      // weak reviews
    13: item(13, [1695, 122], { reviewCount: 10 }),        // too few reviews
    14: item(14, [1667]),                                  // disliked only
    15: item(15, [1742, 122], { deck: 1 }),
  };
  const ids = (view, opts) => rankRecs(items, library, view, opts).map(r => r.item.appId);
  assert.deepEqual(ids(), [10, 15, 11]);
  assert.deepEqual(ids({ minReview: 0 }), [12, 10, 15, 11]);
  assert.deepEqual(ids({ deck: 'good' }), [10, 11]);
  assert.deepEqual(ids({ deck: 'verified' }), [11]);
  assert.deepEqual(ids({ ua: true }), [11]);
  assert.deepEqual(ids({ sort: 'newest' }), [11, 15, 10]);
  assert.deepEqual(ids({}, { hidden: id => id === 10 }), [15, 11]);
  assert.deepEqual(rankRecs(items, []), []);
  const top = rankRecs(items, library)[0];
  assert.deepEqual(top.because.map(e => e.title), ['Witcher', 'Skyrim']);
});

test('becauseOf ignores disliked games', () => {
  assert.deepEqual(becauseOf(item(20, [1667]), library), []);
});

test('sanitizeRecsView falls back to defaults', () => {
  assert.deepEqual(sanitizeRecsView({ deck: 'x', minReview: 55, sort: 'match', ua: 'yes' }), { deck: 'all', minReview: 70, sort: 'match', ua: false });
});

test('entryFromRec makes a valid "considering" Steam entry', () => {
  const e = sanitize({ id: 'steam:1091500', ...entryFromRec({ appId: 1091500, name: 'Cyberpunk 2077', genres: ['rpg'], tagIds: [1695], deck: 3, reviewPercent: 87, reviewCount: 9, reviewScore: 8, cover: 'steam/apps/1091500/a/library_capsule.jpg' }) });
  assert.equal(e.status, 'considering');
  assert.equal(e.steamAppId, 1091500);
  assert.equal(e.steam.deck, 3);
  assert.equal(e.steam.cover, 'steam/apps/1091500/a/library_capsule.jpg');
});

test('becauseOf: one top-rated game with broad tags is not "like" everything', () => {
  // 1716 roguelike, 1695 open world, 122 RPG, 4182/492 generic.
  const lib = [
    game(1, 'Broad Ten', [4182, 492, 1716, 19, 21], { score: 10 }),
    game(2, 'Open RPG', [1695, 122, 4182], { score: 8 }),
  ];
  assert.deepEqual(becauseOf(item(30, [1695, 122, 4182, 492]), lib).map(e => e.title), ['Open RPG']);
  assert.deepEqual(becauseOf(item(31, [1716, 4182]), lib).map(e => e.title), ['Broad Ten']);
});

test('partShares: what each taste part gave to a match, strongest first', async () => {
  const { partShares } = await import('../js/recs.js');
  const parts = [{ key: 'lead', weights: new Map([[1, 1]]) }, { key: 'hours', weights: new Map([[1, 0.5], [2, 1]]) }, { key: 'share', weights: new Map() }];
  const s = partShares([1], parts);
  assert.deepEqual(s.map(x => x.key), ['lead', 'hours']);
  assert.equal(s[0].pct, 67);
  assert.equal(s[1].pct, 33);
  assert.deepEqual(partShares([9], parts), []);
});

test('partRanker: each part against the other games, so games differ', async () => {
  const { partRanker } = await import('../js/recs.js');
  const parts = [{ key: 'hours', weights: new Map([[1, 1]]) }, { key: 'share', weights: new Map([[2, 1]]) }];
  const rank = partRanker(parts, [[1], [2], [3], [4]]);
  assert.deepEqual(rank([1]), [{ key: 'hours', pct: 75 }]);
  assert.deepEqual(rank([2]), [{ key: 'share', pct: 75 }]);
  assert.deepEqual(rank([2, 1]).map(x => x.key), ['share', 'hours']);
});
