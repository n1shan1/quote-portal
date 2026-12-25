import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync, type SQLInputValue, type StatementSync } from "node:sqlite";
import { SCHEMA } from "./schema";

/** Everything the app asks of its database. Another database needs these four, and its own version of the rules in schema.ts. */
export interface Db {
  one<T>(sql: string, ...values: SQLInputValue[]): T | undefined;
  all<T>(sql: string, ...values: SQLInputValue[]): T[];
  /** Returns how many rows changed. */
  run(sql: string, ...values: SQLInputValue[]): number;
  /** All or nothing. Takes the write lock at the start, so what `work` reads can't change before it writes. */
  tx<T>(work: () => T): T;
  close(): void;
}

export function open(path: string, schema = SCHEMA): Db {
  if (path !== ":memory:") mkdirSync(dirname(resolve(/* turbopackIgnore: true */ path)), { recursive: true });
  const raw = new DatabaseSync(path, { timeout: 5000 });
  raw.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;");
  raw.exec(schema);
  const known = new Map<string, StatementSync>();
  const statement = (sql: string) => {
    let found = known.get(sql);
    if (!found) known.set(sql, (found = raw.prepare(sql)));
    return found;
  };
  let inside = false;
  return {
    // SQLite's rows have no prototype, and React refuses to send such objects to the browser.
    one<T>(sql: string, ...values: SQLInputValue[]) {
      const row = statement(sql).get(...values);
      return row && ({ ...row } as T);
    },
    all: <T>(sql: string, ...values: SQLInputValue[]) => statement(sql).all(...values).map((row) => ({ ...row }) as T),
    run: (sql, ...values) => Number(statement(sql).run(...values).changes),
    tx(work) {
      if (inside) return work();
      raw.exec("BEGIN IMMEDIATE");
      inside = true;
      try {
        const result = work();
        if (result instanceof Promise) throw new Error("A transaction can't wait for anything.");
        raw.exec("COMMIT");
        return result;
      } catch (error) {
        raw.exec("ROLLBACK");
        throw error;
      } finally {
        inside = false;
      }
    },
    close: () => raw.close(),
  };
}

// Next.js loads this file more than once. One connection for each file is enough.
const shared = globalThis as { counterfoilDb?: Map<string, Db> };

export function connection(name: string, schema?: string): Db {
  const path = resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || "data", name);
  const all = (shared.counterfoilDb ??= new Map());
  let found = all.get(path);
  if (!found) all.set(path, (found = open(path, schema)));
  return found;
}

export const db = () => connection("counterfoil.db");
