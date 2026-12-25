import { randomUUID } from "node:crypto";
import { afterAll } from "vitest";
import type { Db } from "@/lib/db";
import { openFile } from "@/lib/db-file";
import { openPostgres } from "@/lib/db-postgres";
import { SCHEMA, type Schema } from "@/lib/schema";
import { totals } from "@/lib/money";
import { createQuote, currentVersion, makeLink, saveDraft, sendDraft, type VersionInput } from "@/lib/quotes";
import { addDays } from "@/lib/time";
import { newId, newToken, hashToken } from "@/lib/tokens";

export const NOW = new Date("2026-12-25T15:00:00Z");
export const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

export const DRAFT: VersionInput = {
  scope: "A new roof.", exclusions: ["Painting"], depositPercent: 30, endsAt: addDays(NOW, 14),
  lines: [
    { name: "Shingles", detail: "", unit: "squares", hundredths: 2600, unitCents: 32500, optional: false },
    { name: "Permit", detail: "", unit: "set", hundredths: 100, unitCents: 73950, optional: false },
    { name: "Gutter guards", detail: "", unit: "feet", hundredths: 14000, unitCents: 925, optional: true },
    { name: "Skylight", detail: "", unit: "piece", hundredths: 100, unitCents: 118000, optional: true },
  ],
};

/** With TEST_DATABASE_URL, every test runs on Postgres instead of a file. Each database of a test is a schema of its own. */
export const POSTGRES = process.env.TEST_DATABASE_URL;
if (POSTGRES && !new URL(POSTGRES).pathname.includes("test")) throw new Error("TEST_DATABASE_URL must lead to a database with \"test\" in its name, because the tests delete what they find.");
const opened: { db: Db; name?: string }[] = [];
export function openTest(schema: Schema = SCHEMA, place?: string): Db {
  const name = POSTGRES ? place ?? `t_${randomUUID().replaceAll("-", "")}` : undefined;
  const db = name ? openPostgres(POSTGRES!, name, schema) : openFile(place ?? ":memory:", schema);
  opened.push({ db, name });
  return db;
}
afterAll(async () => {
  for (const name of new Set(opened.map((one) => one.name))) if (name) await opened.find((one) => one.name === name)!.db.run(`DROP SCHEMA ${name} CASCADE`);
  await Promise.all(opened.splice(0).map(({ db }) => db.close()));
}, 60_000);

export async function office(db = openTest()) {
  const workspaceId = newId();
  await db.run("INSERT INTO workspace (id, owner_hash, visitor, created_at, ends_at) VALUES (?, ?, 'test', ?, ?)", workspaceId, hashToken(newToken()), NOW.toISOString(), addDays(NOW, 400).toISOString());
  return { db, workspaceId };
}

/** A sent quote with a link, as a customer gets it. */
export async function sentQuote(input: Partial<VersionInput> = {}, home?: Awaited<ReturnType<typeof office>>) {
  const { db, workspaceId } = home ?? await office();
  const quoteId = await createQuote(db, workspaceId, { name: "Dana Whitfield", email: "dana@example.com", phone: "(614) 555-0118", address: "418 Larkspur Court" }, "New roof", NOW);
  await saveDraft(db, quoteId, { ...DRAFT, ...input }, NOW);
  const sent = await sendDraft(db, quoteId, NOW);
  if (!sent.ok) throw new Error(sent.message);
  const token = await makeLink(db, quoteId, NOW), version = (await currentVersion(db, quoteId))!;
  const [guards, skylight] = version.lines.filter((line) => line.optional).map((line) => line.id);
  const price = (...chosen: string[]) => totals(version.lines, chosen, version.depositPercent).total;
  return { db, workspaceId, quoteId, token, version, guards, skylight, price };
}
