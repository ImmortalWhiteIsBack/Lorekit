export const SCHEMA = `CREATE TABLE IF NOT EXISTS outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, topic TEXT NOT NULL, payload TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0, lease_until INTEGER NOT NULL DEFAULT 0, last_error TEXT, created_at INTEGER NOT NULL, delivered_at INTEGER);
CREATE INDEX IF NOT EXISTS outbox_due ON outbox (state, next_at, id);`;

/* Returns a statement, not a promise: put it in the same db.batch() as your own writes so both commit or neither does. */
export function enqueue(db, topic, payload, now = Date.now()) {
  return db
    .prepare('INSERT INTO outbox (topic, payload, created_at) VALUES (?, ?, ?)')
    .bind(topic, JSON.stringify(payload), now);
}

export async function deliver(db, handler, { limit = 20, maxAttempts = 8, leaseMs = 30_000, now = Date.now() } = {}) {
  const { results } = await db
    .prepare("SELECT * FROM outbox WHERE state = 'pending' AND next_at <= ? AND lease_until <= ? ORDER BY id LIMIT ?")
    .bind(now, now, limit)
    .all();
  const report = { delivered: 0, retried: 0, dead: 0 };
  for (const row of results) {
    const claim = await db
      .prepare("UPDATE outbox SET lease_until = ? WHERE id = ? AND state = 'pending' AND lease_until <= ?")
      .bind(now + leaseMs, row.id, now)
      .run();
    if (claim.meta.changes !== 1) continue;
    try {
      await handler({ id: row.id, topic: row.topic, payload: JSON.parse(row.payload), attempts: row.attempts });
      await db.prepare("UPDATE outbox SET state = 'delivered', delivered_at = ?, lease_until = 0 WHERE id = ?").bind(now, row.id).run();
      report.delivered++;
    } catch (error) {
      const attempts = row.attempts + 1;
      const state = attempts >= maxAttempts ? 'dead' : 'pending';
      const nextAt = now + Math.min(2 ** attempts * 1000, 3_600_000);
      await db
        .prepare('UPDATE outbox SET state = ?, attempts = ?, next_at = ?, lease_until = 0, last_error = ? WHERE id = ?')
        .bind(state, attempts, nextAt, String(error?.message ?? error).slice(0, 500), row.id)
        .run();
      report[state === 'dead' ? 'dead' : 'retried']++;
    }
  }
  return report;
}

/* Moves a dead message back to pending so the next deliver() picks it up again; a no-op for any other state. */
export async function retry(db, id) {
  const { meta } = await db
    .prepare("UPDATE outbox SET state = 'pending', attempts = 0, next_at = 0, lease_until = 0, last_error = NULL WHERE id = ? AND state = 'dead'")
    .bind(id)
    .run();
  return meta.changes === 1;
}

export async function prune(db, { olderThanMs = 7 * 86_400_000, now = Date.now() } = {}) {
  const { meta } = await db
    .prepare("DELETE FROM outbox WHERE state = 'delivered' AND delivered_at < ?")
    .bind(now - olderThanMs)
    .run();
  return meta.changes;
}
