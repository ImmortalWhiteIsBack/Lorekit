import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1 } from '../../test/d1.mjs';
import { SCHEMA, reply, vote, remove, listThread, wilson, controversial } from './index.mjs';

test('builds a nested tree with depth', async () => {
  const db = createD1(SCHEMA);
  const root = await reply(db, { thread: 't', author: 'a', body: 'root' });
  const child = await reply(db, { thread: 't', parentId: root, author: 'b', body: 'child' });
  await reply(db, { thread: 't', parentId: child, author: 'c', body: 'grandchild' });
  const [tree] = await listThread(db, 't');
  assert.equal(tree.replies[0].replies[0].body, 'grandchild');
  assert.equal(tree.replies[0].replies[0].depth, 2);
});

test('rejects a parent from another thread and empty bodies', async () => {
  const db = createD1(SCHEMA);
  const other = await reply(db, { thread: 'x', author: 'a', body: 'hi' });
  await assert.rejects(reply(db, { thread: 't', parentId: other, author: 'a', body: 'hi' }));
  await assert.rejects(reply(db, { thread: 't', author: 'a', body: '  ' }), TypeError);
});

test('votes are one per voter and can change or clear', async () => {
  const db = createD1(SCHEMA);
  const id = await reply(db, { thread: 't', author: 'a', body: 'hi' });
  await vote(db, { postId: id, voter: 'u1', value: 1 });
  await vote(db, { postId: id, voter: 'u1', value: 1 });
  await vote(db, { postId: id, voter: 'u2', value: -1 });
  await vote(db, { postId: id, voter: 'u2', value: 1 });
  let [post] = await listThread(db, 't');
  assert.deepEqual([post.ups, post.downs], [2, 0]);
  await vote(db, { postId: id, voter: 'u1', value: 0 });
  [post] = await listThread(db, 't');
  assert.deepEqual([post.ups, post.downs], [1, 0]);
});

test('best sort uses confidence, not raw ratio', async () => {
  assert.ok(wilson(10, 1) > wilson(1, 0));
  const db = createD1(SCHEMA);
  const lucky = await reply(db, { thread: 't', author: 'a', body: 'one upvote', now: 1000 });
  const solid = await reply(db, { thread: 't', author: 'a', body: 'ten up one down', now: 1000 });
  await vote(db, { postId: lucky, voter: 'v', value: 1 });
  for (let i = 0; i < 10; i++) await vote(db, { postId: solid, voter: `v${i}`, value: 1 });
  await vote(db, { postId: solid, voter: 'hater', value: -1 });
  assert.deepEqual((await listThread(db, 't')).map((p) => p.id), [solid, lucky]);
  assert.deepEqual((await listThread(db, 't', { sort: 'new' })).map((p) => p.id), [solid, lucky], 'same timestamp: newer id first');
});

test('controversial sort: 10 up / 9 down outranks 10 up / 0 down', async () => {
  const now = 1000;
  const db = createD1(SCHEMA);
  const lucky = await reply(db, { thread: 't', author: 'a', body: 'lucky', now });
  const solid = await reply(db, { thread: 't', author: 'a', body: 'solid', now });
  for (let i = 0; i < 10; i++) await vote(db, { postId: solid, voter: `v${i}`, value: 1 });
  for (let i = 0; i < 9; i++) await vote(db, { postId: solid, voter: `h${i}`, value: -1 });
  await vote(db, { postId: lucky, voter: 'v', value: 1 });
  assert.deepEqual(
    (await listThread(db, 't', { sort: 'controversial' })).map((p) => p.id),
    [solid, lucky],
    '10 up / 9 down outranks 10 up / 0 down',
  );
});

test('removed posts stay as placeholders only while they have replies', async () => {
  const db = createD1(SCHEMA);
  const parent = await reply(db, { thread: 't', author: 'a', body: 'parent' });
  await reply(db, { thread: 't', parentId: parent, author: 'b', body: 'reply' });
  const lonely = await reply(db, { thread: 't', author: 'c', body: 'lonely' });
  await remove(db, parent);
  await remove(db, lonely);
  const tree = await listThread(db, 't');
  assert.equal(tree.length, 1);
  assert.deepEqual([tree[0].removed, tree[0].body, tree[0].replies[0].body], [true, null, 'reply']);
});
