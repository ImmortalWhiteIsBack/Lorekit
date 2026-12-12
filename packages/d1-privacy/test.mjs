import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1 } from '../../test/d1.mjs';
import { SCHEMA, exportAccount, deleteAccount, isDeleted } from './index.mjs';

const APP = `PRAGMA foreign_keys = ON;
CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT);
CREATE TABLE posts (id INTEGER PRIMARY KEY, owner TEXT REFERENCES users (id), body TEXT);
INSERT INTO users VALUES ('u1', 'Ana'), ('u2', 'Ben');
INSERT INTO posts (owner, body) VALUES ('u1', 'a'), ('u1', 'b'), ('u2', 'c');`;
const TABLES = [{ table: 'posts', column: 'owner' }, { table: 'users', column: 'id' }];

test('exports only the account rows', async () => {
  const db = createD1(SCHEMA + APP);
  const out = await exportAccount(db, 'u1', TABLES, 0);
  assert.equal(out.exportedAt, '1970-01-01T00:00:00.000Z');
  assert.deepEqual(out.data.posts.map((p) => p.body), ['a', 'b']);
  assert.deepEqual(out.data.users, [{ id: 'u1', name: 'Ana' }]);
});

test('deletes in order, leaves a tombstone and spares other accounts', async () => {
  const db = createD1(SCHEMA + APP);
  assert.deepEqual(await deleteAccount(db, 'u1', TABLES), { posts: 2, users: 1 });
  assert.equal(await isDeleted(db, 'u1'), true);
  assert.equal(await isDeleted(db, 'u2'), false);
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM posts').first('n'), 1);
});

test('rolls back everything if any delete fails', async () => {
  const db = createD1(SCHEMA + APP);
  await assert.rejects(deleteAccount(db, 'u1', [...TABLES].reverse()));
  assert.equal(await isDeleted(db, 'u1'), false);
  assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM posts WHERE owner = 'u1'").first('n'), 2);
});

test('rejects SQL in table or column names', async () => {
  const db = createD1(SCHEMA + APP);
  await assert.rejects(exportAccount(db, 'u1', [{ table: 'users; DROP TABLE users', column: 'id' }]), TypeError);
});
