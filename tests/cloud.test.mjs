import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeCloud, readCloud, needsUpload } from '../js/cloud.js';
import { sanitize } from '../js/logic.js';

const a = sanitize({ id: 'steam:620', title: 'Portal 2', status: 'playing', updated: 10 });
const b = sanitize({ id: 'steam:570', title: 'Dota 2', status: 'playing', updated: 10 });

test('cloud file round trip keeps entries, collections and the Steam profile only', () => {
  const file = JSON.parse(JSON.stringify(makeCloud([a], [{ id: 'cabcd1', name: 'X' }], { steamProfile: 'me', familyToken: 'secret' }, 5)));
  assert.equal(file.settings.familyToken, undefined);
  const back = readCloud(file);
  assert.equal(back.entries[0].title, 'Portal 2');
  assert.equal(back.settings.steamProfile, 'me');
  assert.equal(back.collections.length, 1);
  assert.equal(readCloud({ app: 'other' }), null);
});

test('needsUpload: only when the device has something newer or new', () => {
  assert.equal(needsUpload([a], [a]), false);
  assert.equal(needsUpload([a, b], [a]), true);
  assert.equal(needsUpload([{ ...a, updated: 11, score: 9 }], [a]), true);
  assert.equal(needsUpload([a], [{ ...a, updated: 11 }]), false);
  assert.equal(needsUpload([a], [a], [{ id: 'c1' }], []), true);
});
