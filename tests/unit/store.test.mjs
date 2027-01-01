import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Just enough of a browser's storage
const kept = new Map();
let full = false;
globalThis.localStorage = {
  getItem: key => kept.get(key) ?? null,
  setItem: (key, value) => { if (full) throw new Error('Quota'); kept.set(key, String(value)); },
  removeItem: key => kept.delete(key),
};
const store = await import('../../app/js/services/store.js');

const DATA = { days: { '2027-01-18': { kind: 'shift', code: 'D', title: 'Day shift', shift: 'day', times: { start: '07:00', end: '19:30' } } }, times: ['D 07:00-19:30'] };
const NONE = { days: {}, times: [] };
const CODE = '482913';
beforeEach(() => { full = false; store.deleteAll(); });

test('what’s saved comes back the same', async () => {
  assert.deepEqual(store.open(), { data: NONE });
  await store.save(DATA);
  assert.deepEqual(store.open(), { data: DATA });
});

test('with a passcode on, nothing readable is kept', async () => {
  await store.save(DATA);
  await store.setPasscode(CODE, DATA);
  const text = kept.get('my-roster');
  assert.doesNotMatch(text, /2027|Day shift|07:00/);
  assert.ok(![...kept.values()].some(v => v.includes(CODE)));
  assert.equal(JSON.parse(text).rounds, 600_000);
  store.forgetKey();
  assert.deepEqual(store.open(), { locked: true });
  assert.equal(await store.unlock('111111'), null);
  assert.deepEqual(await store.unlock(CODE), DATA);
  // Saving again stays locked, and never uses the same starting point twice
  await store.save(DATA);
  const again = kept.get('my-roster');
  assert.notEqual(JSON.parse(again).iv, JSON.parse(text).iv);
  assert.notEqual(JSON.parse(again).locked, JSON.parse(text).locked);
});

test('while it’s locked, saving is refused instead of replacing it unlocked', async () => {
  await store.setPasscode(CODE, DATA);
  store.forgetKey();
  const before = kept.get('my-roster');
  await assert.rejects(store.save(NONE), /locked/);
  assert.equal(kept.get('my-roster'), before);
});

test('five wrong tries means waiting, and waiting can’t be skipped', async () => {
  await store.setPasscode(CODE, DATA);
  store.forgetKey();
  for (let i = 0; i < 4; i++) await store.unlock('000000');
  assert.equal(store.waitLeft(), 0);
  await store.unlock('000000');
  assert.equal(store.waitLeft(), 1);
  assert.equal(await store.unlock(CODE), null);   // even the right one
  assert.equal(store.waitLeft(Date.now() + 61_000), 0);
  assert.equal(store.waitLeft(0), 60);            // a clock that's been moved back can't lock it for ever
});

test('turning the passcode off needs the passcode', async () => {
  await store.setPasscode(CODE, DATA);
  assert.equal(await store.removePasscode('000000'), false);
  assert.equal(store.hasPasscode(), true);
  assert.equal(await store.removePasscode(CODE), true);
  assert.deepEqual(store.open(), { data: DATA });
});

test('a backup restores, and a locked one needs its passcode', async () => {
  await store.save(DATA);
  assert.deepEqual(store.readBackup(store.backup()), { data: DATA });
  await store.setPasscode(CODE, DATA);
  const locked = store.backup();
  store.deleteAll();
  assert.deepEqual(store.readBackup(locked), { locked: true });
  assert.equal(await store.openBackup(locked, '000000'), null);
  assert.deepEqual(await store.openBackup(locked, CODE), DATA);
});

test('a page that’s unlocked knows it, even if another tab has deleted what was kept', async () => {
  await store.setPasscode(CODE, DATA);
  kept.clear();
  assert.deepEqual([store.hasPasscode(), store.unlocked()], [false, true]);
  assert.throws(() => store.backup(), /nothing saved/);
  store.forgetKey();
  assert.equal(store.unlocked(), false);
});

test('a passcode has to be six digits, and not one of the first anyone would try', () => {
  for (const code of ['', '1234', '1234567', '48291a']) assert.match(store.whyNot(code), /6 digits/, code);
  for (const code of ['123456', '654321', '777777', '121212', '123123', '112233', '789456', '012345']) assert.match(store.whyNot(code), /too easy/, code);
  assert.equal(store.whyNot(CODE), '');
});

test('files that aren’t backups are refused', () => {
  const locked = { v: 1, locked: 'AAAA', salt: 'AAAA', iv: 'AAAA', rounds: 600_000 };
  for (const text of ['', 'hello', '{}', '[]', 'null', JSON.stringify({ v: 2, data: DATA }), JSON.stringify({ v: 1, data: { days: { x: 1 }, times: [] } }),
    JSON.stringify({ ...locked, rounds: 1e12 }), JSON.stringify({ ...locked, salt: 5 }), ' '.repeat(store.BIGGEST_BACKUP + 1)]) assert.throws(() => store.readBackup(text), /isn’t a backup/);
});

test('damage is noticed, and nothing is written over it', async () => {
  kept.set('my-roster', '{"v":1,"data":');
  assert.deepEqual(store.open(), { broken: true });
  kept.set('my-roster', JSON.stringify({ v: 9, data: DATA }));
  assert.deepEqual(store.open(), { broken: true });
});

test('a change in another tab isn’t written over', async () => {
  await store.save(DATA);
  kept.set('my-roster', JSON.stringify({ v: 1, data: NONE }));
  await assert.rejects(store.save(DATA), /another tab/);
  await assert.rejects(store.setPasscode(CODE, DATA), /another tab/);
  assert.deepEqual(store.open(), { data: NONE });
});

test('it says so when the browser won’t save', async () => {
  full = true;
  await assert.rejects(store.save(DATA), /isn’t letting the app save/);
});
