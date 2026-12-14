export const SCHEMA = `CREATE TABLE IF NOT EXISTS thread_posts (id INTEGER PRIMARY KEY AUTOINCREMENT, thread TEXT NOT NULL, parent_id INTEGER REFERENCES thread_posts (id), depth INTEGER NOT NULL DEFAULT 0, author TEXT NOT NULL, body TEXT, ups INTEGER NOT NULL DEFAULT 0, downs INTEGER NOT NULL DEFAULT 0, removed INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS thread_posts_thread ON thread_posts (thread, id);
CREATE TABLE IF NOT EXISTS thread_votes (post_id INTEGER NOT NULL REFERENCES thread_posts (id), voter TEXT NOT NULL, value INTEGER NOT NULL CHECK (value IN (-1, 1)), PRIMARY KEY (post_id, voter));`;

export async function reply(db, { thread, parentId = null, author, body, now = Date.now() }) {
  if (typeof body !== 'string' || !body.trim()) throw new TypeError('body is required');
  let depth = 0;
  if (parentId !== null) {
    const parent = await db.prepare('SELECT thread, depth FROM thread_posts WHERE id = ?').bind(parentId).first();
    if (!parent || parent.thread !== thread) throw new Error('parent not found in this thread');
    depth = parent.depth + 1;
  }
  const { meta } = await db
    .prepare('INSERT INTO thread_posts (thread, parent_id, depth, author, body, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(thread, parentId, depth, author, body, now)
    .run();
  return meta.last_row_id;
}

/* value 1 = up, -1 = down, 0 = clear. Counts are recomputed from the votes table in the same batch, so they never drift. */
export async function vote(db, { postId, voter, value }) {
  if (![-1, 0, 1].includes(value)) throw new RangeError('value must be -1, 0 or 1');
  const change = value === 0
    ? db.prepare('DELETE FROM thread_votes WHERE post_id = ? AND voter = ?').bind(postId, voter)
    : db
        .prepare('INSERT INTO thread_votes (post_id, voter, value) VALUES (?, ?, ?) ON CONFLICT (post_id, voter) DO UPDATE SET value = excluded.value')
        .bind(postId, voter, value);
  await db.batch([
    change,
    db
      .prepare(
        `UPDATE thread_posts SET
           ups = (SELECT COUNT(*) FROM thread_votes WHERE post_id = ?1 AND value = 1),
           downs = (SELECT COUNT(*) FROM thread_votes WHERE post_id = ?1 AND value = -1)
         WHERE id = ?1`
      )
      .bind(postId),
  ]);
}

export async function remove(db, postId) {
  await db.prepare('UPDATE thread_posts SET removed = 1, body = NULL WHERE id = ?').bind(postId).run();
}

/* Lower bound of the Wilson score interval at 95%: ranks 10 up / 1 down above 1 up / 0 down. */
export function wilson(ups, downs) {
  const n = ups + downs;
  if (n === 0) return 0;
  const z = 1.96;
  const p = ups / n;
  return (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / (1 + (z * z) / n);
}

export function controversial(ups, downs) {
  if (ups === 0 || downs === 0) return 0;
  const n = ups + downs;
  const m = Math.min(ups, downs);
  const M = Math.max(ups, downs);
  return n ** (m / M);
}

export function hot(ups, downs, createdAt) {
  const s = ups - downs;
  return Math.sign(s) * Math.log10(Math.max(Math.abs(s), 1)) + createdAt / 45_000_000;
}

const SORTS = {
  best: (p) => wilson(p.ups, p.downs),
  top: (p) => p.ups - p.downs,
  hot: (p) => hot(p.ups, p.downs, p.created_at),
  new: (p) => p.created_at,
  controversial: (p) => controversial(p.ups, p.downs),
};

/* shortcut: loads up to `limit` posts and builds the tree in memory; paginate by root for threads beyond that. */
export async function listThread(db, thread, { sort = 'best', limit = 500 } = {}) {
  const key = SORTS[sort];
  if (!key) throw new RangeError(`unknown sort: ${sort}`);
  const { results } = await db.prepare('SELECT * FROM thread_posts WHERE thread = ? ORDER BY id LIMIT ?').bind(thread, limit).all();
  const byId = new Map(results.map((p) => [p.id, { ...p, removed: !!p.removed, replies: [] }]));
  const roots = [];
  for (const post of byId.values()) (byId.get(post.parent_id)?.replies ?? roots).push(post);
  const prune = (posts) =>
    posts
      .map((p) => ({ ...p, replies: prune(p.replies) }))
      .filter((p) => !p.removed || p.replies.length)
      .sort((a, b) => key(b) - key(a) || b.id - a.id);
  return prune(roots);
}
