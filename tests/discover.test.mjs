// Proxy side of recommendations: tag sets, the store search URL, parsing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSets, discoverUrl, parseDiscover, MAX_SETS, MAX_SET_TAGS } from '../worker/steam-core.mjs';

const fixture = name => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

test('parseSets: sets by comma, tags by dot, sorted, unique, capped', () => {
  assert.deepEqual(parseSets('1695.122,1742'), [[122, 1695], [1742]]);
  assert.deepEqual(parseSets('122.1695,1695.122,x,,-3,4.4.4'), [[122, 1695], [4]]);
  assert.equal(parseSets('1.2.3.4.5')[0].length, MAX_SET_TAGS);
  assert.equal(parseSets(Array.from({ length: 30 }, (_, i) => i + 1).join(',')).length, MAX_SETS);
  assert.deepEqual(parseSets(''), []);
});

test('discoverUrl: every tag of the set must match, released games only', () => {
  const url = new URL(discoverUrl([122, 1695]));
  assert.equal(url.pathname, '/IStoreQueryService/Query/v1/');
  assert.equal(url.searchParams.get('key'), null);
  const input = JSON.parse(url.searchParams.get('input_json'));
  assert.deepEqual(input.query.filters.tagids_must_match, [{ tagids: [122] }, { tagids: [1695] }]);
  assert.equal(input.query.filters.released_only, true);
  assert.equal(input.context.country_code, 'UA');
});

test('parseDiscover: store order, reviews, Deck, price, release date', () => {
  const list = parseDiscover(fixture('query.json'));
  assert.deepEqual(list.map(r => r.appId), [3393110, 1091500, 3321460]);
  const cp = list[1];
  assert.equal(cp.reviewPercent, 87);
  assert.equal(cp.reviewCount, 917434);
  assert.equal(cp.deck, 3);
  assert.equal(cp.uaOfficial, true);
  assert.equal(cp.price, '1 399,00₴');
  assert.equal(cp.released, 1607558400000);
  assert.deepEqual(cp.tagIds, [4115, 1695, 122, 4182, 1742]);
  assert.ok(cp.cover.startsWith('steam/apps/1091500/'));
  assert.equal(list[0].free, true);
  assert.equal(list[2].discount, 20);
  assert.equal(list[2].cover, '');
  assert.deepEqual(parseDiscover({ response: { metadata: { count: 0 } } }), []);
  assert.equal(parseDiscover({}), null);
});
