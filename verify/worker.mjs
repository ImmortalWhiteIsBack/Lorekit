import { DurableObject } from 'cloudflare:workers';
import * as outbox from '../packages/d1-outbox/index.mjs';
import * as ledger from '../packages/d1-ledger/index.mjs';
import * as privacy from '../packages/d1-privacy/index.mjs';
import * as threads from '../packages/threads/index.mjs';
import * as polls from '../packages/polls/index.mjs';
import { createCache, kvStore } from '../packages/edge-cache/index.mjs';
import { createBudget } from '../packages/llm-budget/index.mjs';
import { suggest, highlight } from '../packages/search-suggest/index.mjs';

export class Budget extends DurableObject {
  budget = createBudget(this.ctx.storage, { limit: 100 });
  reserve(id, n) { return this.budget.reserve(id, n); }
  settle(id, n) { return this.budget.settle(id, n); }
}

const checks = {
  async 'd1-outbox'(env) {
    const db = env.DB;
    await db.exec(outbox.SCHEMA);
    await db.exec('CREATE TABLE IF NOT EXISTS posts (id INTEGER PRIMARY KEY, body TEXT NOT NULL)');
    await db.batch([db.prepare('INSERT INTO posts (body) VALUES (?)').bind('hi'), outbox.enqueue(db, 'post.created', { id: 1 })]);
    let rolledBack = false;
    try { await db.batch([outbox.enqueue(db, 'x', {}), db.prepare('INSERT INTO posts (body) VALUES (NULL)')]); } catch { rolledBack = true; }
    const seen = [];
    const report = await outbox.deliver(db, (m) => seen.push(m.payload.id));
    return rolledBack && report.delivered === 1 && seen[0] === 1;
  },
  async 'd1-ledger'(env) {
    const db = env.DB;
    await db.exec(ledger.SCHEMA);
    await db.batch([ledger.credit(db, { account: 'a', amount: 20, source: 'g1' }), ledger.credit(db, { account: 'a', amount: 20, source: 'g1' })]);
    const one = await ledger.debit(db, { account: 'a', amount: 15, source: 'b1' });
    const dup = await ledger.debit(db, { account: 'a', amount: 15, source: 'b1' });
    const over = await ledger.debit(db, { account: 'a', amount: 15, source: 'b2' });
    const bal = await ledger.balance(db, 'a');
    return one.ok && dup.duplicate && over.reason === 'insufficient_funds' && bal.posted === 5;
  },
  async 'd1-privacy'(env) {
    const db = env.DB;
    await db.exec(privacy.SCHEMA);
    await db.exec('CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT)');
    await db.exec('CREATE TABLE IF NOT EXISTS docs (id INTEGER PRIMARY KEY, owner TEXT REFERENCES users (id), body TEXT)');
    await db.batch([db.prepare("INSERT INTO users VALUES ('u1','Ana'),('u2','Ben')"), db.prepare("INSERT INTO docs (owner, body) VALUES ('u1','a'),('u2','b')")]);
    const tables = [{ table: 'docs', column: 'owner' }, { table: 'users', column: 'id' }];
    const exported = await privacy.exportAccount(db, 'u1', tables);
    let fkRollback = false;
    try { await privacy.deleteAccount(db, 'u1', [...tables].reverse()); } catch { fkRollback = !(await privacy.isDeleted(db, 'u1')); }
    const counts = await privacy.deleteAccount(db, 'u1', tables);
    return exported.data.docs.length === 1 && fkRollback && counts.docs === 1 && counts.users === 1 && (await privacy.isDeleted(db, 'u1'));
  },
  async threads(env) {
    const db = env.DB;
    await db.exec(threads.SCHEMA);
    const root = await threads.reply(db, { thread: 't', author: 'a', body: 'root' });
    const child = await threads.reply(db, { thread: 't', parentId: root, author: 'b', body: 'child' });
    await threads.vote(db, { postId: child, voter: 'v', value: 1 });
    await threads.vote(db, { postId: child, voter: 'v', value: -1 });
    let orphanRejected = false;
    try { await threads.vote(db, { postId: 9999, voter: 'v', value: 1 }); } catch { orphanRejected = true; }
    const [tree] = await threads.listThread(db, 't');
    return tree.replies[0].downs === 1 && tree.replies[0].ups === 0 && orphanRejected;
  },
  async polls(env) {
    const db = env.DB;
    await db.exec(polls.SCHEMA);
    const id = await polls.createPoll(db, { question: 'q', options: ['a', 'b'] });
    const [a, b] = (await polls.results(db, id)).options.map((o) => o.id);
    await polls.vote(db, { pollId: id, voter: 'u', optionIds: [a] });
    await polls.vote(db, { pollId: id, voter: 'u', optionIds: [b] });
    const r = await polls.results(db, id, { viewer: 'u' });
    return r.voters === 1 && r.options[1].votes === 1 && r.options[1].mine && !r.options[0].mine;
  },
  async 'edge-cache'(env) {
    const one = createCache({ store: kvStore(env.KV) });
    const two = createCache({ store: kvStore(env.KV) });
    await one.get('k', async () => 'first', { ttl: 60, tags: ['t'] });
    const shared = await two.get('k', async () => 'second', { ttl: 60, tags: ['t'] });
    await two.invalidateTag('t');
    const after = await one.get('k', async () => 'reloaded', { ttl: 60, tags: ['t'] });
    return shared === 'first' && after === 'reloaded';
  },
  async 'llm-budget'(env) {
    const stub = env.BUDGET.get(env.BUDGET.idFromName('user-1'));
    const a = await stub.reserve('r1', 60);
    const b = await stub.reserve('r2', 50);
    await stub.settle('r1', 20);
    const c = await stub.reserve('r2', 50);
    return a.ok && !b.ok && c.ok && c.remaining === 30;
  },
  async 'search-suggest'() {
    const [r] = suggest('dargon', [{ label: 'Dragon Rider' }, { label: 'Café' }]);
    const [lig] = suggest('file', [{ label: 'ﬁle Manager' }]);
    return r.item.label === 'Dragon Rider' && highlight(lig.item.label, lig.range)[0].text === 'ﬁle';
  },
};

export default {
  async fetch(request, env) {
    const out = {};
    for (const [name, check] of Object.entries(checks)) {
      try { out[name] = (await check(env)) ? 'pass' : 'FAIL'; } catch (e) { out[name] = `ERROR: ${e.message}`; }
    }
    return Response.json(out);
  },
};
