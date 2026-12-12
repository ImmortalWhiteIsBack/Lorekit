import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1 } from '../../test/d1.mjs';
import { SCHEMA, credit, debit, post, balance, history, transfer } from './index.mjs';

test('credits are idempotent by source', async () => {
  const db = createD1(SCHEMA);
  await db.batch([credit(db, { account: 'a', amount: 50, source: 'quest:1' })]);
  await db.batch([credit(db, { account: 'a', amount: 50, source: 'quest:1' })]);
  assert.deepEqual(await balance(db, 'a'), { posted: 50, pending: 0 });
});

test('pending credits do not count until posted', async () => {
  const db = createD1(SCHEMA);
  await db.batch([credit(db, { account: 'a', amount: 30, source: 'sale:9', pending: true })]);
  assert.deepEqual(await balance(db, 'a'), { posted: 0, pending: 30 });
  assert.equal((await debit(db, { account: 'a', amount: 10, source: 'buy:1' })).reason, 'insufficient_funds');
  assert.equal(await post(db, 'sale:9'), true);
  assert.equal(await post(db, 'sale:9'), false);
  assert.deepEqual(await balance(db, 'a'), { posted: 30, pending: 0 });
});

test('debits cannot overdraw and retry safely', async () => {
  const db = createD1(SCHEMA);
  await db.batch([credit(db, { account: 'a', amount: 20, source: 'gift:1' })]);
  assert.deepEqual(await debit(db, { account: 'a', amount: 15, source: 'buy:1' }), { ok: true });
  assert.deepEqual(await debit(db, { account: 'a', amount: 15, source: 'buy:1' }), { ok: true, duplicate: true });
  assert.deepEqual(await debit(db, { account: 'a', amount: 15, source: 'buy:2' }), { ok: false, reason: 'insufficient_funds' });
  assert.deepEqual(await debit(db, { account: 'b', amount: 15, source: 'buy:1' }), { ok: false, reason: 'source_conflict' });
  assert.equal((await balance(db, 'a')).posted, 5);
});

test('rejects non-integer and non-positive amounts', async () => {
  const db = createD1(SCHEMA);
  assert.throws(() => credit(db, { account: 'a', amount: 1.5, source: 'x' }), RangeError);
  await assert.rejects(debit(db, { account: 'a', amount: -1, source: 'y' }), RangeError);
});

test('history pages newest first', async () => {
  const db = createD1(SCHEMA);
  await db.batch([1, 2, 3].map((n) => credit(db, { account: 'a', amount: n, source: `s${n}` })));
  const page = await history(db, 'a', { limit: 2 });
  assert.deepEqual(page.map((e) => e.amount), [3, 2]);
  assert.deepEqual((await history(db, 'a', { before: page[1].id })).map((e) => e.amount), [1]);
});

test('transfer debits one account and credits another, idempotent by source', async () => {
  const db = createD1(SCHEMA);
  await db.batch([credit(db, { account: 'a', amount: 100, source: 'fund:1' })]);
  assert.deepEqual(await transfer(db, { from: 'a', to: 'b', amount: 40, source: 'tx:1' }), { ok: true });
  assert.deepEqual(await balance(db, 'a'), { posted: 60, pending: 0 });
  assert.deepEqual(await balance(db, 'b'), { posted: 40, pending: 0 });
  assert.deepEqual(await transfer(db, { from: 'a', to: 'b', amount: 40, source: 'tx:1' }), { ok: true, duplicate: true });
  assert.deepEqual(await balance(db, 'b'), { posted: 40, pending: 0 });
  assert.deepEqual(await transfer(db, { from: 'a', to: 'b', amount: 100, source: 'tx:2' }), { ok: false, reason: 'insufficient_funds' });
  assert.deepEqual(await balance(db, 'a'), { posted: 60, pending: 0 });
  assert.deepEqual(await balance(db, 'b'), { posted: 40, pending: 0 });
});

test('transfer is atomic when the batch fails once: balances unchanged, retry completes', async () => {
  const db = createD1(SCHEMA);
  await db.batch([credit(db, { account: 'a', amount: 100, source: 'fund:1' })]);
  const realBatch = db.batch;
  let shouldFail = true;
  db.batch = async (statements) => {
    if (shouldFail) {
      shouldFail = false;
      throw new Error('network blip');
    }
    return realBatch(statements);
  };
  await assert.rejects(transfer(db, { from: 'a', to: 'b', amount: 40, source: 'tx:atomic' }), /network blip/);
  assert.deepEqual(await balance(db, 'a'), { posted: 100, pending: 0 });
  assert.deepEqual(await balance(db, 'b'), { posted: 0, pending: 0 });
  assert.deepEqual(await transfer(db, { from: 'a', to: 'b', amount: 40, source: 'tx:atomic' }), { ok: true });
  assert.deepEqual(await balance(db, 'a'), { posted: 60, pending: 0 });
  assert.deepEqual(await balance(db, 'b'), { posted: 40, pending: 0 });
});

test('transfer rolls back when the credit source is taken by a different entry', async () => {
  const db = createD1(SCHEMA);
  await db.batch([credit(db, { account: 'a', amount: 100, source: 'fund:1' })]);
  await db.batch([credit(db, { account: 'x', amount: 99, source: 'tx:taken:credit' })]);
  assert.deepEqual(await transfer(db, { from: 'a', to: 'b', amount: 40, source: 'tx:taken' }), { ok: false, reason: 'source_conflict' });
  assert.deepEqual(await balance(db, 'a'), { posted: 100, pending: 0 });
  assert.deepEqual(await balance(db, 'b'), { posted: 0, pending: 0 });
  assert.deepEqual(await balance(db, 'x'), { posted: 99, pending: 0 });
});

test('transfer retry to a different destination is a source conflict, not a duplicate', async () => {
  const db = createD1(SCHEMA);
  await db.batch([credit(db, { account: 'a', amount: 100, source: 'fund:1' })]);
  assert.deepEqual(await transfer(db, { from: 'a', to: 'b', amount: 40, source: 'tx:1' }), { ok: true });
  assert.deepEqual(await transfer(db, { from: 'a', to: 'c', amount: 40, source: 'tx:1' }), { ok: false, reason: 'source_conflict' });
  assert.deepEqual(await balance(db, 'a'), { posted: 60, pending: 0 });
  assert.deepEqual(await balance(db, 'b'), { posted: 40, pending: 0 });
  assert.deepEqual(await balance(db, 'c'), { posted: 0, pending: 0 });
});

test('transfer rolls back the debit when the credit leg fails inside the batch', async () => {
  const db = createD1(SCHEMA);
  await db.batch([credit(db, { account: 'a', amount: 100, source: 'fund:1' })]);
  await db.prepare(
    "CREATE TRIGGER reject_credit BEFORE INSERT ON ledger_entries WHEN NEW.source = 'tx:rollback:credit' BEGIN SELECT RAISE(ABORT, 'credit rejected'); END"
  ).run();
  await assert.rejects(transfer(db, { from: 'a', to: 'b', amount: 40, source: 'tx:rollback' }), /credit rejected/);
  assert.deepEqual(await balance(db, 'a'), { posted: 100, pending: 0 });
  assert.deepEqual(await balance(db, 'b'), { posted: 0, pending: 0 });
  await db.prepare('DROP TRIGGER reject_credit').run();
  assert.deepEqual(await transfer(db, { from: 'a', to: 'b', amount: 40, source: 'tx:rollback' }), { ok: true });
  assert.deepEqual(await balance(db, 'a'), { posted: 60, pending: 0 });
  assert.deepEqual(await balance(db, 'b'), { posted: 40, pending: 0 });
});

test('a credit with matching fields cannot be reused as half of a new transfer', async () => {
  const db = createD1(SCHEMA);
  await db.batch([
    credit(db, { account: 'a', amount: 100, source: 'fund:a' }),
    credit(db, { account: 'b', amount: 40, source: 'tx:1:credit' }),
  ]);
  assert.deepEqual(await transfer(db, { from: 'a', to: 'b', amount: 40, source: 'tx:1' }), { ok: false, reason: 'source_conflict' });
  assert.equal((await balance(db, 'a')).posted, 100);
  assert.equal((await balance(db, 'b')).posted, 40);
});
test('an ordinary debit cannot be reused as half of a new transfer', async () => {
  const db = createD1(SCHEMA);
  await db.batch([credit(db, { account: 'a', amount: 100, source: 'fund:a' })]);
  await debit(db, { account: 'a', amount: 40, source: 'tx:1' });
  assert.deepEqual(await transfer(db, { from: 'a', to: 'b', amount: 40, source: 'tx:1' }), { ok: false, reason: 'source_conflict' });
  assert.equal((await balance(db, 'a')).posted, 60);
  assert.equal((await balance(db, 'b')).posted, 0);
});
