export const SCHEMA = `CREATE TABLE IF NOT EXISTS account_tombstones (
  account TEXT PRIMARY KEY,
  deleted_at INTEGER NOT NULL
);`;

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

/* Table and column names are interpolated into SQL, so only plain identifiers pass. */
function checked(tables) {
  for (const { table, column } of tables) {
    if (!IDENT.test(table) || !IDENT.test(column)) throw new TypeError(`invalid identifier in ${table}.${column}`);
  }
  return tables;
}

export async function exportAccount(db, account, tables, now = Date.now()) {
  const data = {};
  for (const { table, column } of checked(tables)) {
    const { results } = await db.prepare(`SELECT * FROM ${table} WHERE ${column} = ?`).bind(account).all();
    data[table] = results.map((row) => ({ ...row }));
  }
  return { account, exportedAt: new Date(now).toISOString(), data };
}

/* List child tables before their parents: deletes run in the given order inside one transaction. */
export async function deleteAccount(db, account, tables, now = Date.now()) {
  const results = await db.batch([
    ...checked(tables).map(({ table, column }) => db.prepare(`DELETE FROM ${table} WHERE ${column} = ?`).bind(account)),
    db.prepare('INSERT OR IGNORE INTO account_tombstones (account, deleted_at) VALUES (?, ?)').bind(account, now),
  ]);
  return Object.fromEntries(tables.map(({ table }, i) => [table, results[i].meta.changes]));
}

export async function isDeleted(db, account) {
  return (await db.prepare('SELECT 1 FROM account_tombstones WHERE account = ?').bind(account).first()) !== null;
}
