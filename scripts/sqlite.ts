import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { readFileSync } from "node:fs";
import type { D1Database } from "@cloudflare/workers-types";
export function database(path = ":memory:") {
  const sql = new DatabaseSync(path);
  sql.exec(
    "PRAGMA foreign_keys=ON;" +
      readFileSync("migrations/0001.sql", "utf8") +
      readFileSync("migrations/0002.sql", "utf8").trim() +
      "\n" +
      readFileSync("migrations/0003.sql", "utf8"),
  );
  function prepare(text: string) {
    const stmt = sql.prepare(text);
    let args: SQLInputValue[] = [];
    return {
      bind(...values: SQLInputValue[]) {
        args = values;
        return this;
      },
      first(key?: string) {
        const row = stmt.get(...args);
        return key ? (row?.[key] ?? null) : (row ?? null);
      },
      all() {
        return { results: stmt.all(...args) };
      },
      run() {
        return { meta: stmt.run(...args) };
      },
    };
  }
  const DB = {
    prepare,
    batch(statements: ReturnType<typeof prepare>[]) {
      sql.exec("BEGIN IMMEDIATE");
      try {
        const result = statements.map((s) => s.all());
        sql.exec("COMMIT");
        return result;
      } catch (e) {
        sql.exec("ROLLBACK");
        throw e;
      }
    },
  } as unknown as D1Database;
  return { sql, DB };
}
