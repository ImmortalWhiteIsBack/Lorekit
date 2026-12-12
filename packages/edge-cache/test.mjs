import test from 'node:test';
import assert from 'node:assert/strict';
import { createCache, kvStore } from './index.mjs';

const clock = (start = 0) => {
  let t = start;
  return { now: () => t, tick: (ms) => (t += ms) };
};

const fakeKv = () => {
  const map = new Map();
  return { map, get: async (k) => (map.has(k) ? JSON.parse(map.get(k)) : null), put: async (k, v) => void map.set(k, v) };
};

test('serves fresh entries without calling the loader', async () => {
  const c = clock();
  const cache = createCache({ now: c.now });
  let calls = 0;
  const loader = async () => ++calls;
  assert.equal(await cache.get('k', loader, { ttl: 10 }), 1);
  c.tick(9_000);
  assert.equal(await cache.get('k', loader, { ttl: 10 }), 1);
  c.tick(2_000);
  assert.equal(await cache.get('k', loader, { ttl: 10 }), 2);
});

test('concurrent misses share one load', async () => {
  const cache = createCache();
  let calls = 0;
  const loader = () => new Promise((r) => setTimeout(() => r(++calls), 10));
  const values = await Promise.all([1, 2, 3].map(() => cache.get('k', loader)));
  assert.deepEqual(values, [1, 1, 1]);
});

test('stale-while-revalidate returns stale and refreshes in the background', async () => {
  const c = clock();
  const pending = [];
  const cache = createCache({ now: c.now, waitUntil: (p) => pending.push(p) });
  let calls = 0;
  const loader = async () => ++calls;
  await cache.get('k', loader, { ttl: 1, swr: 10 });
  c.tick(2_000);
  assert.equal(await cache.get('k', loader, { ttl: 1, swr: 10 }), 1);
  await Promise.all(pending);
  assert.equal(await cache.get('k', loader, { ttl: 1, swr: 10 }), 2);
  c.tick(20_000);
  assert.equal(await cache.get('k', loader, { ttl: 1, swr: 10 }), 3);
});

test('tag invalidation drops every entry carrying the tag', async () => {
  const cache = createCache();
  let n = 0;
  await cache.get('a', async () => ++n, { tags: ['user:1'] });
  await cache.get('b', async () => ++n, { tags: ['user:2'] });
  await cache.invalidateTag('user:1');
  assert.equal(await cache.get('a', async () => ++n, { tags: ['user:1'] }), 3);
  assert.equal(await cache.get('b', async () => ++n, { tags: ['user:2'] }), 2);
});

test('a shared store carries entries and invalidations across isolates', async () => {
  const kv = fakeKv();
  const one = createCache({ store: kvStore(kv) });
  const two = createCache({ store: kvStore(kv) });
  await one.get('k', async () => 'from-one', { ttl: 60, tags: ['t'] });
  assert.equal(await two.get('k', async () => 'from-two', { ttl: 60, tags: ['t'] }), 'from-one');
  await two.invalidateTag('t');
  assert.equal(await one.get('k', async () => 'reloaded', { ttl: 60, tags: ['t'] }), 'reloaded');
});

test('a failed load is not cached', async () => {
  const cache = createCache();
  await assert.rejects(cache.get('k', async () => { throw new Error('boom'); }));
  assert.equal(await cache.get('k', async () => 'ok'), 'ok');
});
