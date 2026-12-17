// A stand-in for Cloudflare's D1 database, backed by Node's built-in SQLite.
// It covers the small part of the D1 API the service uses.
import { DatabaseSync } from 'node:sqlite';

export function makeD1(path = ':memory:') {
  const db = new DatabaseSync(path);
  const statement = (sql, args = []) => ({
    bind: (...next) => statement(sql, next),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    first: async () => db.prepare(sql).get(...args) ?? null,
    run: async () => {
      const result = db.prepare(sql).run(...args);
      return { meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
    }
  });
  return {
    prepare: sql => statement(sql),
    batch: async list => {
      const out = [];
      for (const item of list) out.push(await item.run());
      return out;
    },
    exec: async sql => db.exec(sql)
  };
}
