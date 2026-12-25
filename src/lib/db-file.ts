import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import type { Db, Value } from "./db";
import type { Schema } from "./schema";

/** SQLite, built into Node. `:memory:` keeps nothing. */
export function openFile(path: string, schema: Schema): Db {
  if (path !== ":memory:") mkdirSync(dirname(resolve(/* turbopackIgnore: true */ path)), { recursive: true });
  const raw = new DatabaseSync(path, { timeout: 5000 });
  raw.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;");
  raw.exec(schema.tables + schema.fileRules);
  const known = new Map<string, StatementSync>();
  const statement = (sql: string) => {
    let found = known.get(sql);
    if (!found) known.set(sql, (found = raw.prepare(sql)));
    return found;
  };
  const inside: Db = {
    // SQLite's rows have no prototype, and React refuses to send such objects to the browser.
    async one<T>(sql: string, ...values: Value[]) {
      const row = statement(sql).get(...values);
      return row && ({ ...row } as T);
    },
    all: async <T>(sql: string, ...values: Value[]) => statement(sql).all(...values).map((row) => ({ ...row }) as T),
    run: async (sql, ...values) => Number(statement(sql).run(...values).changes),
    tx: (work) => work(inside),
    close: async () => raw.close(),
  };

  // There is one connection. While a transaction waits for its next step, everybody else waits for the transaction.
  let last: Promise<unknown> = Promise.resolve();
  const alone = <T>(work: () => Promise<T>): Promise<T> => {
    const mine = last.then(work);
    last = mine.catch(() => {});
    return mine;
  };
  return {
    one: (sql, ...values) => alone(() => inside.one(sql, ...values)),
    all: (sql, ...values) => alone(() => inside.all(sql, ...values)),
    run: (sql, ...values) => alone(() => inside.run(sql, ...values)),
    tx: (work) => alone(async () => {
      raw.exec("BEGIN IMMEDIATE");
      try {
        const result = await work(inside);
        raw.exec("COMMIT");
        return result;
      } catch (error) {
        raw.exec("ROLLBACK");
        throw error;
      }
    }),
    close: () => alone(inside.close),
  };
}
