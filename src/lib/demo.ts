import { createHash } from "node:crypto";
import type { Db } from "./db";
import { seed } from "./seed";
import { addDays } from "./time";
import { hashToken, looksLikeToken, newId, newToken } from "./tokens";

/** A visitor gets an own copy of the office for one day. Nobody sees another one's. */
export type Workspace = { id: string; endsAt: string };
const startsAnHour = () => Number(process.env.DEMO_START_LIMIT) || 20;

export function startDemo(db: Db, visitor: string, now: Date): { workspaceId: string; owner: string; quoteId: string } | null {
  return db.tx(() => {
    db.run("DELETE FROM workspace WHERE ends_at < ?", now.toISOString());
    db.run("DELETE FROM payment_event WHERE received_at < ?", addDays(now, -100).toISOString());
    // The address itself isn't kept, only a hash that changes every day.
    const key = createHash("sha256").update(`${visitor} ${now.toISOString().slice(0, 10)}`).digest("hex");
    const { count } = db.one<{ count: number }>("SELECT count(*) AS count FROM workspace WHERE visitor = ? AND created_at > ?", key, addDays(now, -1 / 24).toISOString())!;
    if (count >= startsAnHour()) return null;
    const workspaceId = newId(), owner = newToken();
    db.run("INSERT INTO workspace (id, owner_hash, visitor, created_at, ends_at) VALUES (?, ?, ?, ?, ?)", workspaceId, hashToken(owner), key, now.toISOString(), addDays(now, 1).toISOString());
    return { workspaceId, owner, quoteId: seed(db, workspaceId, now) };
  });
}

export const workspaceOf = (db: Db, owner: string | undefined, now: Date) => owner && looksLikeToken(owner)
  ? db.one<Workspace>("SELECT id, ends_at AS endsAt FROM workspace WHERE owner_hash = ? AND ends_at > ?", hashToken(owner), now.toISOString()) : undefined;
