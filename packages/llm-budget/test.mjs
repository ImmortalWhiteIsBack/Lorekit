import test from 'node:test';
import assert from 'node:assert/strict';
import { createBudget } from './index.mjs';

const memoryStorage = () => {
  const map = new Map();
  return { get: async (k) => structuredClone(map.get(k)), put: async (k, v) => void map.set(k, structuredClone(v)) };
};

test('reservations hold budget until settled at the real cost', async () => {
  const b = createBudget(memoryStorage(), { limit: 100 });
  assert.deepEqual(await b.reserve('r1', 60), { ok: true, remaining: 40 });
  assert.deepEqual(await b.reserve('r2', 50), { ok: false, remaining: 40 });
  assert.deepEqual(await b.settle('r1', 20), { ok: true, remaining: 80 });
  assert.equal((await b.reserve('r2', 50)).ok, true);
});

test('overruns are charged and block further reservations', async () => {
  const b = createBudget(memoryStorage(), { limit: 100 });
  await b.reserve('r1', 10);
  await b.settle('r1', 130);
  assert.equal(await b.remaining(), -30);
  assert.equal((await b.reserve('r2', 1)).ok, false);
});

test('reserve is idempotent and release frees the hold', async () => {
  const b = createBudget(memoryStorage(), { limit: 100 });
  await b.reserve('r1', 70);
  assert.equal((await b.reserve('r1', 70)).remaining, 30);
  await b.release('r1');
  assert.equal(await b.remaining(), 100);
  assert.equal((await b.settle('r1', 5)).ok, false, 'already settled');
});

test('the window resets spending', async () => {
  let t = 0;
  const b = createBudget(memoryStorage(), { limit: 10, windowMs: 1000, now: () => t });
  await b.reserve('r1', 10);
  await b.settle('r1', 10);
  assert.equal((await b.reserve('r2', 1)).ok, false);
  t = 1000;
  assert.equal((await b.reserve('r2', 1)).ok, true);
});

test('rejects bad amounts', async () => {
  const b = createBudget(memoryStorage(), { limit: 10 });
  await assert.rejects(b.reserve('r', 0), RangeError);
  await assert.rejects(b.settle('r', -1), RangeError);
  assert.throws(() => createBudget(memoryStorage(), { limit: 0 }), RangeError);
});
