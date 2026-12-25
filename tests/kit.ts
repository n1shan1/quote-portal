import { open } from "@/lib/db";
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

export function office(path = ":memory:") {
  const db = open(path), workspaceId = newId();
  db.run("INSERT INTO workspace (id, owner_hash, visitor, created_at, ends_at) VALUES (?, ?, 'test', ?, ?)", workspaceId, hashToken(newToken()), NOW.toISOString(), addDays(NOW, 400).toISOString());
  return { db, workspaceId };
}

/** A sent quote with a link, as a customer gets it. */
export function sentQuote(input: Partial<VersionInput> = {}, home = office()) {
  const { db, workspaceId } = home;
  const quoteId = createQuote(db, workspaceId, { name: "Dana Whitfield", email: "dana@example.com", phone: "(614) 555-0118", address: "418 Larkspur Court" }, "New roof", NOW);
  saveDraft(db, quoteId, { ...DRAFT, ...input }, NOW);
  const sent = sendDraft(db, quoteId, NOW);
  if (!sent.ok) throw new Error(sent.message);
  const token = makeLink(db, quoteId, NOW), version = currentVersion(db, quoteId)!;
  const [guards, skylight] = version.lines.filter((line) => line.optional).map((line) => line.id);
  const price = (...chosen: string[]) => totals(version.lines, chosen, version.depositPercent).total;
  return { db, workspaceId, quoteId, token, version, guards, skylight, price };
}
