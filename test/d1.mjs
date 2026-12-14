import { DatabaseSync } from 'node:sqlite';

/* Minimal in-memory stand-in for Cloudflare D1, covering prepare/bind/first/all/run/batch/exec. */
export function createD1(schema = '') {
  const sqlite = new DatabaseSync(':memory:');
  /* Real D1 exec() treats every line as a separate statement, so a statement split across lines fails there and must fail here. */
  const exec = (sql) => {
    for (const line of sql.split('\n')) if (line.trim()) sqlite.exec(line);
  };
  if (schema) exec(schema);
  const statement = (sql, args = []) => ({
    sql,
    args,
    bind: (...values) => statement(sql, values),
    first: async (column) => {
      const row = sqlite.prepare(sql).get(...args) ?? null;
      return column && row ? row[column] : row;
    },
    all: async () => ({ results: sqlite.prepare(sql).all(...args), success: true }),
    run: async () => {
      const info = sqlite.prepare(sql).run(...args);
      return { success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
    },
  });
  return {
    prepare: (sql) => statement(sql),
    exec: async (sql) => exec(sql),
    batch: async (statements) => {
      sqlite.exec('BEGIN');
      try {
        const results = [];
        for (const s of statements) {
          results.push(await (/^SELECT\b/i.test(s.sql.trim()) ? s.all() : s.run()));
        }
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
