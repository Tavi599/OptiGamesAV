import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAIN_ID, profileKeys, sanitizeProfiles, addProfile, renameProfile, removeProfile, setActive, newProfileId } from '../js/profiles.js';

test('main list keeps the original storage keys', () => {
  assert.deepEqual(profileKeys(MAIN_ID), { entries: 'ogav.entries.v1', settings: 'ogav.settings.v1', playlog: 'ogav.playlog.v1' });
  assert.equal(profileKeys('pabcd1234').entries, 'ogav.p.pabcd1234.entries.v1');
});

test('sanitize: always has main, drops bad ids, falls back to main', () => {
  assert.deepEqual(sanitizeProfiles(null), { active: MAIN_ID, list: [{ id: MAIN_ID, name: '' }] });
  const r = sanitizeProfiles({ active: 'pxxxx9999', list: [{ id: 'bad id' }, { id: 'pabcd1234', name: '  Брат  ' }, { id: 'pabcd1234' }] });
  assert.deepEqual(r.list.map(p => p.id), [MAIN_ID, 'pabcd1234']);
  assert.equal(r.list[1].name, 'Брат');
  assert.equal(r.active, MAIN_ID);
});

test('add, rename, switch, remove', () => {
  let r = sanitizeProfiles(null);
  const id = newProfileId(() => 0.5);
  assert.match(id, /^p[a-z0-9]{8}$/);
  r = addProfile(r, 'Друг', id);
  r = renameProfile(r, id, 'Друг 2');
  r = setActive(r, id);
  assert.equal(r.active, id);
  assert.equal(r.list[1].name, 'Друг 2');
  assert.equal(setActive(r, 'pnope0000').active, id);
  assert.equal(removeProfile(r, MAIN_ID), r);
  r = removeProfile(r, id);
  assert.equal(r.active, MAIN_ID);
  assert.equal(r.list.length, 1);
});
