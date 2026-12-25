import { createHash } from "node:crypto";
import type { Db } from "./db";
import { COMPANY } from "./company";
import { lineCents, totals } from "./money";
import { ACCEPTED_LINK_DAYS, currentVersion, findQuote, note, openLink, openOffer, type Quote, readChoice, type Refusal, refuse, saveChoice, type Version } from "./quotes";
import { addDays } from "./time";
import { newId } from "./tokens";
import { consentText } from "./words";

export type Acceptance = { id: string; quoteId: string; versionId: string; name: string; consent: string; acceptedAt: string; totalCents: number; depositCents: number; record: string; fingerprint: string };

export const acceptanceOf = (db: Db, quoteId: string) => db.one<Acceptance>(
  `SELECT id, quote_id AS "quoteId", version_id AS "versionId", name, consent, accepted_at AS "acceptedAt", total_cents AS "totalCents", deposit_cents AS "depositCents", record, fingerprint
   FROM acceptance WHERE quote_id = ?`, quoteId);

/** Everything both sides agreed on, always written in the same order. Its hash is the fingerprint on both copies. */
export function recordOf(quote: Quote, version: Version, chosen: string[], signed: { name: string; consent: string; at: string }): string {
  const sum = totals(version.lines, chosen, version.depositPercent);
  return JSON.stringify({
    company: COMPANY.name, quote: quote.number, version: version.number, title: quote.title,
    customer: quote.customer.name, address: quote.customer.address,
    scope: version.scope, exclusions: version.exclusions,
    lines: version.lines.filter((line) => !line.optional || chosen.includes(line.id))
      .map((line) => ({ name: line.name, detail: line.detail, hundredths: line.hundredths, unit: line.unit, unitCents: line.unitCents, cents: lineCents(line), optional: line.optional })),
    totalCents: sum.total, depositCents: sum.deposit, currency: "usd",
    consent: signed.consent, name: signed.name, acceptedAt: signed.at,
  });
}
export const fingerprintOf = (record: string) => createHash("sha256").update(record).digest("hex");

export type AcceptInput = { token: string; versionId: string; chosen: string[]; shownTotal: number; name: string; agreed: boolean };

/**
 * Locks the version the customer read, at the price of the saved lines.
 * `shownTotal` is what their screen said. It can only stop the acceptance, never set a price.
 */
export async function accept(db: Db, input: AcceptInput, now: Date): Promise<{ ok: true; acceptance: Acceptance } | Refusal> {
  return await db.tx(async (db) => {
    const name = input.name.trim().replace(/\s+/g, " ");
    const offer = await openOffer(db, input.token, input.versionId, now);
    if (!offer.ok) {
      // A second press of the same button finds its own acceptance and is no error.
      const link = await openLink(db, input.token, now);
      const done = offer.reason === "accepted" && link.ok ? await acceptanceOf(db, link.quoteId) : undefined;
      return done && done.name === name && done.totalCents === input.shownTotal ? { ok: true, acceptance: done } : offer;
    }
    const { quote, version } = offer;
    const chosen = readChoice(version, input.chosen);
    if (!chosen) return refuse("options", "One of these options isn't part of the quote.");
    const sum = totals(version.lines, chosen, version.depositPercent);
    if (sum.total !== input.shownTotal) return refuse("total", "The total on your screen was out of date. Check the new one, then accept.");
    if (name.length < 2 || name.length > 80 || !/\p{L}/u.test(name)) return refuse("name", "Type your full name.");
    if (!input.agreed) return refuse("consent", "Tick the box to accept.");

    const at = now.toISOString(), consent = consentText(quote.number, version.number, sum.total, sum.deposit);
    const record = recordOf(quote, version, chosen, { name, consent, at });
    await saveChoice(db, version, chosen);
    await db.run("UPDATE version SET state = 'accepted' WHERE id = ?", version.id);
    await db.run("DELETE FROM version WHERE quote_id = ? AND state = 'draft'", quote.id);
    await db.run("INSERT INTO acceptance (id, quote_id, version_id, name, consent, accepted_at, total_cents, deposit_cents, record, fingerprint) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      newId(), quote.id, version.id, name, consent, at, sum.total, sum.deposit, record, fingerprintOf(record));
    await db.run("UPDATE link SET ends_at = ? WHERE quote_id = ? AND stopped_at IS NULL", addDays(now, ACCEPTED_LINK_DAYS).toISOString(), quote.id);
    await note(db, quote.id, "accepted", "customer", { version: version.number, total: sum.total, name }, now);
    return { ok: true, acceptance: (await acceptanceOf(db, quote.id))! };
  });
}

/** Recomputes the fingerprint from the locked rows. False means that somebody changed the database by hand. */
export async function matches(db: Db, quoteId: string): Promise<boolean> {
  const kept = await acceptanceOf(db, quoteId), quote = await findQuote(db, quoteId), version = await currentVersion(db, quoteId);
  if (!kept || !quote || !version) return false;
  const saved = JSON.parse(kept.record) as { customer: string; address: string; title: string };
  const now = recordOf({ ...quote, title: saved.title, customer: { ...quote.customer, name: saved.customer, address: saved.address } }, version, version.chosen, { name: kept.name, consent: kept.consent, at: kept.acceptedAt });
  return fingerprintOf(kept.record) === kept.fingerprint && fingerprintOf(now) === kept.fingerprint;
}
