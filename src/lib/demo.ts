import { createHash } from "node:crypto";
import type { Db } from "./db";
import { openFile } from "./db-file";
import { SCHEMA } from "./schema";
import { copyWorkspace, seed } from "./seed";
import { addDays } from "./time";
import { hashToken, looksLikeToken, newId, newToken } from "./tokens";

/** A visitor gets an own copy of the office for one day. Nobody sees another one's. */
export type Workspace = { id: string; endsAt: string };
const startsAnHour = () => Number(process.env.DEMO_START_LIMIT) || 20;

export async function startDemo(db: Db, visitor: string, now: Date): Promise<{ workspaceId: string; owner: string; quoteId: string } | null> {
  await db.run("DELETE FROM workspace WHERE ends_at < ?", now.toISOString());
  await db.run("DELETE FROM payment_event WHERE received_at < ?", addDays(now, -100).toISOString());
  // The address itself isn't kept, only a hash that changes every day.
  const key = createHash("sha256").update(`${visitor} ${now.toISOString().slice(0, 10)}`).digest("hex");
  const full = async (at: Db) => (await at.one<{ count: number }>("SELECT count(*) AS count FROM workspace WHERE visitor = ? AND created_at > ?", key, addDays(now, -1 / 24).toISOString()))!.count >= startsAnHour();
  if (await full(db)) return null;

  const workspaceId = newId(), owner = newToken();
  const enter = (at: Db) => at.run("INSERT INTO workspace (id, owner_hash, visitor, created_at, ends_at) VALUES (?, ?, ?, ?, ?)", workspaceId, hashToken(owner), key, now.toISOString(), addDays(now, 1).toISOString());
  // 90 days of work are more than a thousand small steps. They run in memory, and only the result travels to the database.
  const desk = openFile(":memory:", SCHEMA);
  try {
    await enter(desk);
    const quoteId = await seed(desk, workspaceId, now);
    return await db.tx(async (db) => {
      if (await full(db)) return null;
      await enter(db);
      await copyWorkspace(desk, db);
      return { workspaceId, owner, quoteId };
    });
  } finally {
    await desk.close();
  }
}

export const workspaceOf = async (db: Db, owner: string | undefined, now: Date) => owner && looksLikeToken(owner)
  ? await db.one<Workspace>(`SELECT id, ends_at AS "endsAt" FROM workspace WHERE owner_hash = ? AND ends_at > ?`, hashToken(owner), now.toISOString()) : undefined;
