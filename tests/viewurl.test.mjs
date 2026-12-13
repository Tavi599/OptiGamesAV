import { test } from 'node:test';
import assert from 'node:assert/strict';
import { viewToQuery, queryToView } from '../js/viewurl.js';
import { DEFAULT_VIEW } from '../js/filters.js';

test('the default view gives an empty address', () => {
  assert.equal(viewToQuery(DEFAULT_VIEW), '');
  assert.equal(queryToView(''), null);
  assert.equal(queryToView('#'), null);
});

test('a view survives the round trip through the address', () => {
  const view = { ...DEFAULT_VIEW, status: 'planned', decks: ['verified', 'liked'], hours: ['never'], genres: ['rpg'], shelves: ['steam', 'epic'], both: true, added: 30, minReview: 80, pick: 'likeAny', sort: 'match', dir: -1, q: 'dark souls', ranges: { year: [2015, null] } };
  const q = viewToQuery(view);
  const back = queryToView('?' + q);
  for (const k of ['status', 'decks', 'hours', 'genres', 'shelves', 'both', 'added', 'minReview', 'pick', 'sort', 'dir', 'q']) assert.deepEqual(back[k], view[k], k);
  assert.deepEqual(back.ranges, { year: [2015, null] });
});

test('nothing unknown comes in from a link', () => {
  const v = queryToView('?decks=verified,evil&added=12&both=yes&hours=never&ranges=year:abc:2020,bogus:1:2&foo=bar');
  assert.deepEqual(v.decks, ['verified']);
  assert.equal(v.added, 0);
  assert.equal(v.both, false);
  assert.deepEqual(v.ranges, { year: [null, 2020] });
  assert.equal('foo' in v, false);
  const w = queryToView('?status=evil&sort=nope&pick=bad');
  assert.deepEqual([w.status, w.sort, w.pick], ['all', DEFAULT_VIEW.sort, 'all']);
});
