export const SCHEMA = `CREATE TABLE IF NOT EXISTS ledger_entries (id INTEGER PRIMARY KEY AUTOINCREMENT, account TEXT NOT NULL, amount INTEGER NOT NULL CHECK (amount <> 0), source TEXT NOT NULL UNIQUE, state TEXT NOT NULL CHECK (state IN ('pending', 'posted')), memo TEXT, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ledger_account ON ledger_entries (account, state, id);`;

/* `source` is the idempotency key: the same award or charge recorded twice is ignored, so retries can never double-pay. */
export function credit(db, { account, amount, source, memo = null, pending = false, now = Date.now() }) {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new RangeError('amount must be a positive integer');
  return db
    .prepare('INSERT OR IGNORE INTO ledger_entries (account, amount, source, state, memo, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(account, amount, source, pending ? 'pending' : 'posted', memo, now);
}

/* Conditional debit insert shared by debit() and transfer(): posts only when the account's
   posted balance covers the amount, checked inside the same statement so concurrent debits cannot overdraw. */
function debitEntry(db, { account, amount, source, memo, now }) {
  return db
    .prepare(
      `INSERT OR IGNORE INTO ledger_entries (account, amount, source, state, memo, created_at)
       SELECT ?, ?, ?, 'posted', ?, ?
       WHERE (SELECT COALESCE(SUM(amount), 0) FROM ledger_entries WHERE account = ? AND state = 'posted') >= ?`
    )
    .bind(account, -amount, source, memo, now, account, amount);
}

/* Inserts only when the posted balance covers the amount, checked inside the same statement so concurrent debits cannot overdraw. */
export async function debit(db, { account, amount, source, memo = null, now = Date.now() }) {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new RangeError('amount must be a positive integer');
  const { meta } = await debitEntry(db, { account, amount, source, memo, now }).run();
  if (meta.changes === 1) return { ok: true };
  const existing = await db.prepare('SELECT account, amount FROM ledger_entries WHERE source = ?').bind(source).first();
  if (existing && existing.account === account && existing.amount === -amount) return { ok: true, duplicate: true };
  return { ok: false, reason: existing ? 'source_conflict' : 'insufficient_funds' };
}

/* Moves `amount` from `from` to `to` as one idempotent operation keyed by `source`.
   Both legs run in a single db.batch(), so they commit or roll back together: a
   failed batch cannot debit `from` without crediting `to`, and a retry is safe.
   The debit leg reserves the funds first (like debit()), so the transfer is refused
   when `from` cannot cover the amount; the credit leg is gated on that debit row
   existing (same statement/transaction), so a refused or conflicting debit never
   mints an unbacked credit. Retrying with the same `source` is a no-op.
   The credit leg is a plain INSERT (not OR IGNORE): if `${source}:credit` is already
   taken by a different account/amount, the insert fails and the debit leg rolls back
   with it, instead of reporting success while `to` is never credited. A correct
   pre-existing credit row selects no row, so duplicate retries stay no-ops. */
export async function transfer(db, { from, to, amount, source, memo = null, now = Date.now() }) {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new RangeError('amount must be a positive integer');
  const debitStmt = debitEntry(db, { account: from, amount, source, memo, now });
  const creditStmt = db
    .prepare(
      `INSERT INTO ledger_entries (account, amount, source, state, memo, created_at)
       SELECT ?, ?, ?, 'posted', ?, ?
       WHERE EXISTS (SELECT 1 FROM ledger_entries WHERE source = ? AND account = ? AND amount = ?)
         AND NOT EXISTS (SELECT 1 FROM ledger_entries WHERE source = ? AND account = ? AND amount = ?)`
    )
    .bind(to, amount, `${source}:credit`, memo, now, source, from, -amount, `${source}:credit`, to, amount);
  let results;
  try {
    results = await db.batch([debitStmt, creditStmt]);
  } catch (error) {
    /* The batch rolled back, so no leg committed. Only reclassify as a conflict when a
       mismatched `${source}:credit` entry is actually present; other failures propagate. */
    let creditExisting = null;
    try {
      creditExisting = await db.prepare('SELECT account, amount FROM ledger_entries WHERE source = ?').bind(`${source}:credit`).first();
    } catch {
      /* fall through and rethrow the original batch error */
    }
    if (creditExisting && !(creditExisting.account === to && creditExisting.amount === amount)) {
      return { ok: false, reason: 'source_conflict' };
    }
    throw error;
  }
  const [debitResult] = results;
  if (debitResult.meta.changes === 1) return { ok: true };
  const existing = await db.prepare('SELECT account, amount FROM ledger_entries WHERE source = ?').bind(source).first();
  if (existing && existing.account === from && existing.amount === -amount) return { ok: true, duplicate: true };
  return { ok: false, reason: existing ? 'source_conflict' : 'insufficient_funds' };
}

export async function post(db, source) {
  const { meta } = await db.prepare("UPDATE ledger_entries SET state = 'posted' WHERE source = ? AND state = 'pending'").bind(source).run();
  return meta.changes === 1;
}

export async function balance(db, account) {
  const row = await db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN state = 'posted' THEN amount END), 0) AS posted,
              COALESCE(SUM(CASE WHEN state = 'pending' THEN amount END), 0) AS pending
       FROM ledger_entries WHERE account = ?`
    )
    .bind(account)
    .first();
  return { posted: row.posted, pending: row.pending };
}

export async function history(db, account, { limit = 50, before = Number.MAX_SAFE_INTEGER } = {}) {
  const { results } = await db
    .prepare('SELECT id, amount, source, state, memo, created_at FROM ledger_entries WHERE account = ? AND id < ? ORDER BY id DESC LIMIT ?')
    .bind(account, before, limit)
    .all();
  return results;
}
