import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1 } from '../../test/d1.mjs';
import { SCHEMA, enqueue, deliver, prune, retry } from './index.mjs';

const setup = () => createD1(SCHEMA + '\nCREATE TABLE posts (id INTEGER PRIMARY KEY, body TEXT NOT NULL);');

test('message commits atomically with the business write', async () => {
  const db = setup();
  await db.batch([db.prepare('INSERT INTO posts (body) VALUES (?)').bind('hi'), enqueue(db, 'post.created', { id: 1 })]);
  await assert.rejects(db.batch([enqueue(db, 'post.created', { id: 2 }), db.prepare('INSERT INTO posts (body) VALUES (NULL)')]));
  const seen = [];
  const report = await deliver(db, (m) => seen.push(m.payload.id));
  assert.deepEqual(seen, [1]);
  assert.equal(report.delivered, 1);
});

test('failures back off, then go dead after maxAttempts', async () => {
  const db = setup();
  await db.batch([enqueue(db, 't', {})]);
  const fail = () => { throw new Error('down'); };
  assert.equal((await deliver(db, fail, { now: 0, maxAttempts: 2 })).retried, 1);
  assert.equal((await deliver(db, fail, { now: 1000, maxAttempts: 2 })).retried, 0, 'still backing off');
  assert.equal((await deliver(db, fail, { now: 2000, maxAttempts: 2 })).dead, 1);
  const row = await db.prepare('SELECT state, last_error FROM outbox').first();
  assert.deepEqual({ ...row }, { state: 'dead', last_error: 'down' });
});

test('a leased message is not delivered twice', async () => {
  const db = setup();
  await db.batch([enqueue(db, 't', {})]);
  let calls = 0;
  const slow = async () => { calls++; await deliver(db, () => calls++, { now: 5 }); };
  await deliver(db, slow, { now: 5 });
  assert.equal(calls, 1);
});

test('retry resets a dead message so it can be delivered again', async () => {
  const db = setup();
  await db.batch([enqueue(db, 't', { id: 1 })]);
  await deliver(db, () => { throw new Error('down'); }, { now: 0, maxAttempts: 1 });
  assert.deepEqual({ ...(await db.prepare('SELECT state, attempts, last_error FROM outbox').first()) }, { state: 'dead', attempts: 1, last_error: 'down' });
  assert.equal(await retry(db, 1), true);
  assert.deepEqual({ ...(await db.prepare('SELECT state, attempts, last_error FROM outbox').first()) }, { state: 'pending', attempts: 0, last_error: null });
  const seen = [];
  assert.equal((await deliver(db, (m) => seen.push(m.payload.id), { now: 0 })).delivered, 1);
  assert.deepEqual(seen, [1]);
});

test('retry does nothing to messages that are not dead', async () => {
  const db = setup();
  await db.batch([enqueue(db, 'a', {}), enqueue(db, 'b', {})]);
  await deliver(db, () => { throw new Error('down'); }, { now: 0, maxAttempts: 2, limit: 1 });
  await deliver(db, () => {}, { now: 0 });
  const before = (await db.prepare('SELECT id, state, attempts, next_at, last_error FROM outbox ORDER BY id').all()).results.map((r) => ({ ...r }));
  assert.deepEqual(before, [
    { id: 1, state: 'pending', attempts: 1, next_at: 2000, last_error: 'down' },
    { id: 2, state: 'delivered', attempts: 0, next_at: 0, last_error: null },
  ]);
  assert.equal(await retry(db, 1), false);
  assert.equal(await retry(db, 2), false);
  assert.equal(await retry(db, 999), false);
  const after = (await db.prepare('SELECT id, state, attempts, next_at, last_error FROM outbox ORDER BY id').all()).results.map((r) => ({ ...r }));
  assert.deepEqual(after, before);
});

test('prune removes only old delivered rows', async () => {
  const db = setup();
  await db.batch([enqueue(db, 'a', {}), enqueue(db, 'b', {})]);
  await deliver(db, () => {}, { now: 0, limit: 1 });
  assert.equal(await prune(db, { olderThanMs: 10, now: 100 }), 1);
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM outbox').first('n'), 1);
});
