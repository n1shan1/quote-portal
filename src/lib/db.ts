import { resolve } from "node:path";
import { openFile } from "./db-file";
import { openPostgres } from "./db-postgres";
import { SCHEMA, type Schema } from "./schema";

export type Value = string | number | null;
/** Everything the app asks of its database. Two kinds exist: a file for this computer, and Postgres for a host. */
export interface Db {
  one<T>(sql: string, ...values: Value[]): Promise<T | undefined>;
  all<T>(sql: string, ...values: Value[]): Promise<T[]>;
  /** Returns how many rows changed. */
  run(sql: string, ...values: Value[]): Promise<number>;
  /**
   * All or nothing, and as if nobody else wrote in the meantime.
   * `work` must use the database it is given. Postgres may run it again, so it does nothing but read and write there.
   */
  tx<T>(work: (db: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

// Next.js loads this file more than once. One connection for each database is enough.
const shared = globalThis as { counterfoilDb?: Map<string, Db> };

/** With DATABASE_URL, a schema of that name in Postgres. Without it, a file in DATA_DIR. */
export function connection(name: string, schema: Schema): Db {
  // Neon's pooled address forgets which schema a connection uses, so the direct one comes first.
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  const place = url ? `${name} at ${url}` : resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || "data", `${name}.db`);
  const all = (shared.counterfoilDb ??= new Map());
  let found = all.get(place);
  if (!found) all.set(place, (found = url ? openPostgres(url, name, schema) : openFile(place, schema)));
  return found;
}

export const db = () => connection("counterfoil", SCHEMA);
