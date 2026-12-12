import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DICT, GENRE_NAMES, t, setLang, defaultLang } from '../js/i18n.js';
import { STATUSES, MARKS, SOURCES } from '../js/schema.js';
import { SORTS } from '../js/filters.js';

test('every text has both English and Ukrainian', () => {
  for (const [key, pair] of Object.entries({ ...DICT, ...GENRE_NAMES })) {
    assert.ok(Array.isArray(pair) && pair.length === 2 && pair[0] && pair[1], key);
  }
});

test('every data key has a label', () => {
  const keys = [...STATUSES.map(s => 'status.' + s), ...MARKS.map(m => 'mark.' + m), ...MARKS.map(m => `mark.${m}.short`),
    ...SOURCES.map(s => 'source.' + s), ...SORTS.map(s => 'sort.' + s.id)];
  for (let i = 1; i <= 10; i++) keys.push('score.' + i);
  for (const k of keys) assert.ok(DICT[k], k);
});

test('every t() key used in the code exists', () => {
  const dir = new URL('../js/', import.meta.url);
  for (const file of readdirSync(dir)) {
    const src = readFileSync(new URL(file, dir), 'utf8');
    for (const [, key] of src.matchAll(/\bt\('([\w.]+)'/g)) {
      // A prefix ('status.' + id) is checked by the data-key test above.
      if (!key.endsWith('.')) assert.ok(DICT[key], `${file}: ${key}`);
    }
  }
});

test('placeholders and language choice', () => {
  setLang('uk');
  assert.equal(t('lib.count', { n: 3 }), 'Ігор: 3');
  setLang('en');
  assert.equal(t('lib.count', { n: 3 }), '3 games');
  assert.equal(defaultLang('uk-UA'), 'uk');
  assert.equal(defaultLang('en-US'), 'en');
  assert.equal(defaultLang(undefined), 'en');
});
