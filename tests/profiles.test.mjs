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

import { checkName, checkPin, makePin, verifyPin, setPin, register, signIn, signOut, needsSignIn, canClaimMain } from '../js/profiles.js';

test('local accounts: name and PIN checks', () => {
  const r = addProfile(sanitizeProfiles(null), 'Брат', 'pabcd1234');
  assert.equal(checkName(r, '  '), 'name.empty');
  assert.equal(checkName(r, 'брат'), 'name.taken');
  assert.equal(checkName(r, 'Брат', 'pabcd1234'), '');
  assert.equal(checkName(r, 'Друг'), '');
  assert.equal(checkPin('', ''), '');
  assert.equal(checkPin('', '1234'), 'pin.repeat');
  assert.equal(checkPin('12', '12'), 'pin.length');
  assert.equal(checkPin('1234', '1235'), 'pin.repeat');
  assert.equal(checkPin('1234', '1234'), '');
});

test('local accounts: PIN hash verifies and survives sanitize', async () => {
  const pin = await makePin('2580', '00112233445566778899aabbccddeeff', 1000);
  assert.match(pin.hash, /^[0-9a-f]{64}$/);
  assert.equal(await makePin(''), null);
  let r = setPin(addProfile(sanitizeProfiles(null), 'Друг', 'pabcd1234'), 'pabcd1234', pin);
  r = sanitizeProfiles(JSON.parse(JSON.stringify(r)));
  const p = r.list[1];
  assert.deepEqual(p.pin, pin);
  assert.equal(await verifyPin(p, '2580'), true);
  assert.equal(await verifyPin(p, '2581'), false);
  assert.equal(await verifyPin(r.list[0], 'anything'), true);
  assert.equal(setPin(r, 'pabcd1234', null).list[1].pin, undefined);
  // A broken PIN record is dropped instead of locking the account forever.
  assert.equal(sanitizeProfiles({ list: [{ id: 'pabcd1234', pin: { salt: 'x', hash: 'y', iter: 5 } }] }).list[1].pin, undefined);
});

test('local accounts: register, sign out, sign in, lock', () => {
  const pin = { salt: 'a'.repeat(32), hash: 'b'.repeat(64), iter: 1000 };
  let r = sanitizeProfiles(null);
  assert.equal(canClaimMain(r, true), true);
  assert.equal(canClaimMain(r, false), false);
  const claimed = register(r, { name: 'Оля', pin, claimMain: true });
  assert.equal(claimed.active, MAIN_ID);
  assert.equal(claimed.list.length, 1);
  assert.equal(claimed.list[0].name, 'Оля');
  r = register(r, { name: 'Друг', pin, id: 'pabcd1234' });
  assert.equal(r.active, 'pabcd1234');
  assert.equal(needsSignIn(r, null), true);
  assert.equal(needsSignIn(r, 'pabcd1234'), false);
  r = signOut(r);
  assert.equal(sanitizeProfiles(r).signedOut, true);
  assert.equal(needsSignIn(r, 'pabcd1234'), true);
  r = signIn(r, MAIN_ID);
  assert.equal(r.signedOut, undefined);
  assert.equal(needsSignIn(r, null), false);
  assert.equal(signIn(r, 'pnope0000'), r);
});

import { accountForEmail, nameFromEmail } from '../js/profiles.js';
test('local accounts: Google email lookup and name', () => {
  let r = addProfile(sanitizeProfiles(null), 'olia', 'pabcd1234');
  const emails = { pabcd1234: 'Olia@Gmail.com' };
  assert.equal(accountForEmail(r, 'olia@gmail.com', id => emails[id]), 'pabcd1234');
  assert.equal(accountForEmail(r, 'x@gmail.com', id => emails[id]), null);
  assert.equal(accountForEmail(r, '', () => ''), null);
  assert.equal(nameFromEmail(r, 'olia@gmail.com'), 'olia 2');
  assert.equal(nameFromEmail(r, 'brat@gmail.com'), 'brat');
});
