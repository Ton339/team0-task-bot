// Minimal D1 stand-in backed by node:sqlite, enough for Store.
import { createRequire } from "node:module";
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");
import { readFileSync } from "node:fs";

export function fakeD1(): D1Database {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  const stmt = (sql: string, args: unknown[] = []): any => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    run: async () => {
      const r = db.prepare(sql).run(...(args as any[]));
      return { success: true, meta: { changes: Number(r.changes) } };
    },
    all: async () => ({ results: db.prepare(sql).all(...(args as any[])), success: true, meta: {} }),
    first: async () => db.prepare(sql).get(...(args as any[])) ?? null,
  });
  return {
    prepare: (sql: string) => stmt(sql),
    batch: async (stmts: any[]) => Promise.all(stmts.map((s) => s.run())),
  } as unknown as D1Database;
}
