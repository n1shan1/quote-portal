import { Pool, type PoolClient, types } from "pg";
import type { Db, Value } from "./db";
import type { Schema } from "./schema";

const BIGINT = 20, NUMERIC = 1700;
/** Counts and sums arrive as text, because they could be too long for a number. Ours are cents, far below that. */
const getTypeParser = ((id: number, format?: "text" | "binary") => id === BIGINT || id === NUMERIC ? Number : types.getTypeParser(id, format)) as typeof types.getTypeParser;

const numbered = new Map<string, string>();
/** The app writes ? for a value, Postgres wants $1, $2 and so on. */
function translate(sql: string) {
  let found = numbered.get(sql);
  if (!found) { let n = 0; numbered.set(sql, (found = sql.replace(/\?/g, () => `$${++n}`))); }
  return found;
}

const codeOf = (error: unknown) => (error as { code?: string } | null)?.code;
/** Two transactions got in each other's way, or waited for each other. Nothing was written, so trying again is right. */
const collided = (error: unknown) => codeOf(error) === "40001" || codeOf(error) === "40P01";
const TRIES = 12;

const speak = (query: PoolClient["query"]): Omit<Db, "tx" | "close"> => ({
  one: async <T>(sql: string, ...values: Value[]) => (await query(translate(sql), values)).rows[0] as T | undefined,
  all: async <T>(sql: string, ...values: Value[]) => (await query(translate(sql), values)).rows as T[],
  run: async (sql, ...values) => (await query(translate(sql), values)).rowCount ?? 0,
});

/** `name` is a schema of its own inside the database. The first connection creates it. */
export function openPostgres(url: string, name: string, schema: Schema): Db {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`Not a name for a schema: ${name}`);
  const pool = new Pool({ connectionString: url, max: 4, idleTimeoutMillis: 5000, connectionTimeoutMillis: 15_000, options: `-c search_path=${name}`, types: { getTypeParser } });
  // A database that sleeps closes its idle connections. The next request opens a new one.
  pool.on("error", (error) => console.warn("An idle database connection closed.", error.message));

  async function prepare() {
    const client = await pool.connect();
    const there = async () => (await client.query("SELECT 1 FROM information_schema.tables WHERE table_schema = $1 LIMIT 1", [name])).rowCount;
    try {
      if (await there()) return;
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [name]);
      if (!(await there())) await client.query(`CREATE SCHEMA IF NOT EXISTS ${name}; ${forPostgres(schema.tables)} ${schema.postgresRules}`);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }
  let prepared: Promise<void> | undefined;
  const ready = () => (prepared ??= prepare().catch((error) => { prepared = undefined; throw error; }));

  async function once<T>(work: (db: Db) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    let broken = false;
    const inside: Db = { ...speak(client.query.bind(client) as PoolClient["query"]), tx: (more) => more(inside), close: async () => {} };
    try {
      await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
      const result = await work(inside);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => { broken = true; });
      throw error;
    } finally {
      client.release(broken);
    }
  }

  return {
    ...speak((async (sql: string, values: Value[]) => { await ready(); return pool.query(sql, values); }) as unknown as PoolClient["query"]),
    async tx(work) {
      await ready();
      for (let n = 1; ; n++) {
        try {
          return await once(work);
        } catch (error) {
          if (!collided(error) || n === TRIES) throw error;
          await new Promise((done) => setTimeout(done, Math.random() * Math.min(20 * 2 ** n, 500)));
        }
      }
    },
    close: () => pool.end(),
  };
}

/** The tables are written once, for SQLite. These are the only differences. */
const forPostgres = (tables: string) => tables
  .replace(/\) STRICT(, WITHOUT ROWID)?;/g, ");")
  .replace(/INTEGER PRIMARY KEY AUTOINCREMENT/g, "BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY")
  .replace(/\bINTEGER\b/g, "BIGINT");
