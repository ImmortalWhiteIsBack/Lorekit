import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1 } from '../../test/d1.mjs';
import { SCHEMA, enqueue, deliver, prune } from './index.mjs';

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

test('prune removes only old delivered rows', async () => {
  const db = setup();
  await db.batch([enqueue(db, 'a', {}), enqueue(db, 'b', {})]);
  await deliver(db, () => {}, { now: 0, limit: 1 });
  assert.equal(await prune(db, { olderThanMs: 10, now: 100 }), 1);
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM outbox').first('n'), 1);
});
