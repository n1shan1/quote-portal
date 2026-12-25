import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { accept, acceptanceOf, fingerprintOf, matches } from "@/lib/accept";
import { open } from "@/lib/db";
import { choose, currentVersion, draftOf, openLink, saveDraft, sendDraft } from "@/lib/quotes";
import { addDays } from "@/lib/time";
import { newToken } from "@/lib/tokens";
import { at, DRAFT, NOW, office, sentQuote } from "./kit";

const signed = (quote: ReturnType<typeof sentQuote>, chosen: string[] = []) =>
  ({ token: quote.token, versionId: quote.version.id, chosen, shownTotal: quote.price(...chosen), name: "Dana Whitfield", agreed: true });

describe("accepting a quote", () => {
  test("keeps the version, the options, the name, the time, the sentence and the price", () => {
    const quote = sentQuote(), done = accept(quote.db, signed(quote, [quote.guards]), at(10));
    expect(done).toMatchObject({ ok: true, acceptance: { versionId: quote.version.id, name: "Dana Whitfield", acceptedAt: at(10).toISOString(), totalCents: 1048450, depositCents: 314535 } });
    const kept = acceptanceOf(quote.db, quote.quoteId)!;
    expect(kept.consent).toBe("I accept version 1 of quote 1001 from Harrow & Pike Roofing for $10,484.50, with a deposit of $3,145.35. Typing my name here counts as my signature.");
    expect(JSON.parse(kept.record)).toMatchObject({ quote: 1001, version: 1, totalCents: 1048450, name: "Dana Whitfield", lines: [{ name: "Shingles" }, { name: "Permit" }, { name: "Gutter guards", optional: true }] });
    expect(currentVersion(quote.db, quote.quoteId)).toMatchObject({ state: "accepted", chosen: [quote.guards] });
    expect(matches(quote.db, quote.quoteId)).toBe(true);
  });
  test("a price changed in the browser stops the acceptance and never becomes the price", () => {
    const quote = sentQuote();
    for (const shownTotal of [1, 0, -5, quote.price() - 1, quote.price() + 1, Number.NaN]) expect(accept(quote.db, { ...signed(quote), shownTotal }, NOW)).toMatchObject({ ok: false, reason: "total" });
    expect(acceptanceOf(quote.db, quote.quoteId)).toBeUndefined();
  });
  test("options that are hidden from the price are refused", () => {
    const quote = sentQuote();
    expect(accept(quote.db, { ...signed(quote), chosen: [quote.guards] }, NOW)).toMatchObject({ ok: false, reason: "total" });
    expect(accept(quote.db, { ...signed(quote), chosen: ["free-roof"] }, NOW)).toMatchObject({ ok: false, reason: "options" });
  });
  test("an expired quote can't be accepted, not even a millisecond late", () => {
    const quote = sentQuote();
    expect(accept(quote.db, signed(quote), DRAFT.endsAt)).toMatchObject({ ok: false, reason: "expired" });
    expect(accept(quote.db, signed(quote), addDays(DRAFT.endsAt, 60))).toMatchObject({ ok: false, reason: "ended" });
    expect(accept(quote.db, signed(quote), new Date(DRAFT.endsAt.getTime() - 1)).ok).toBe(true);
  });
  test("a replaced quote can't be accepted, although the page is still open", () => {
    const quote = sentQuote();
    saveDraft(quote.db, quote.quoteId, DRAFT, at(1));
    sendDraft(quote.db, quote.quoteId, at(2));
    expect(accept(quote.db, signed(quote), at(3))).toMatchObject({ ok: false, reason: "replaced" });
    expect(accept(quote.db, { ...signed(quote), versionId: currentVersion(quote.db, quote.quoteId)!.id }, at(4)).ok).toBe(true);
  });
  test("a guessed link, a version of another quote and a closed quote can't be accepted", () => {
    const home = office(), quote = sentQuote({}, home), other = sentQuote({}, home);
    expect(accept(home.db, { ...signed(quote), token: newToken() }, NOW)).toMatchObject({ ok: false, reason: "unknown" });
    expect(accept(home.db, { ...signed(quote), versionId: other.version.id }, NOW)).toMatchObject({ ok: false, reason: "replaced" });
    home.db.run("UPDATE quote SET closed_at = ? WHERE id = ?", NOW.toISOString(), quote.quoteId);
    expect(accept(home.db, signed(quote), NOW)).toMatchObject({ ok: false, reason: "closed" });
  });
  test("a name and the tick are needed", () => {
    const quote = sentQuote();
    for (const name of ["", " ", "D", "12 34", "x".repeat(81)]) expect(accept(quote.db, { ...signed(quote), name }, NOW)).toMatchObject({ ok: false, reason: "name" });
    expect(accept(quote.db, { ...signed(quote), agreed: false }, NOW)).toMatchObject({ ok: false, reason: "consent" });
  });
});

describe("after the acceptance", () => {
  test("pressing twice accepts once, and another name can't take over", () => {
    const quote = sentQuote(), first = accept(quote.db, signed(quote), NOW), second = accept(quote.db, signed(quote), at(1));
    expect(second).toEqual(first);
    expect(accept(quote.db, { ...signed(quote), name: "Somebody Else" }, at(2))).toMatchObject({ ok: false, reason: "accepted" });
    expect(quote.db.one("SELECT count(*) AS n FROM acceptance")).toEqual({ n: 1 });
    expect(quote.db.one("SELECT count(*) AS n FROM activity WHERE kind = 'accepted'")).toEqual({ n: 1 });
  });
  test("nothing about it can change any more", () => {
    const quote = sentQuote();
    accept(quote.db, signed(quote, [quote.guards]), NOW);
    expect(choose(quote.db, quote.token, quote.version.id, [], NOW)).toMatchObject({ ok: false, reason: "accepted" });
    for (const sql of ["UPDATE acceptance SET total_cents = 1", "UPDATE acceptance SET name = 'x'", "DELETE FROM acceptance", "DELETE FROM choice", "UPDATE version SET state = 'replaced'", "UPDATE version SET state = 'sent'", "UPDATE line SET unit_cents = 1"])
      expect(() => quote.db.run(sql), sql).toThrow("locked");
    expect(matches(quote.db, quote.quoteId)).toBe(true);
  });
  test("a draft in progress is dropped, and no new version can be sent", () => {
    const quote = sentQuote();
    saveDraft(quote.db, quote.quoteId, DRAFT, NOW);
    accept(quote.db, signed(quote), NOW);
    expect(draftOf(quote.db, quote.quoteId)).toBeUndefined();
    saveDraft(quote.db, quote.quoteId, DRAFT, NOW);
    expect(sendDraft(quote.db, quote.quoteId, NOW)).toMatchObject({ ok: false, reason: "accepted" });
  });
  test("the link keeps working for half a year", () => {
    const quote = sentQuote();
    accept(quote.db, signed(quote), NOW);
    expect(openLink(quote.db, quote.token, addDays(NOW, 179)).ok).toBe(true);
    expect(openLink(quote.db, quote.token, addDays(NOW, 181)).ok).toBe(false);
  });
  test("the fingerprint notices a changed copy", () => {
    const quote = sentQuote();
    accept(quote.db, signed(quote), NOW);
    const { record, fingerprint } = acceptanceOf(quote.db, quote.quoteId)!;
    expect(fingerprintOf(record)).toBe(fingerprint);
    expect(fingerprintOf(record.replace("918950", "918951"))).not.toBe(fingerprint);
  });
  test("a whole workspace can still be removed", () => {
    const quote = sentQuote();
    accept(quote.db, signed(quote, [quote.guards]), NOW);
    quote.db.run("DELETE FROM workspace");
    for (const table of ["quote", "version", "line", "choice", "acceptance", "link", "activity"]) expect(quote.db.one(`SELECT count(*) AS n FROM ${table}`), table).toEqual({ n: 0 });
  });
});

test("two connections can't both accept, and a failed step leaves nothing behind", () => {
  const folder = mkdtempSync(join(tmpdir(), "counterfoil-"));
  try {
    const path = join(folder, "test.db"), quote = sentQuote({}, office(path)), second = open(path);
    expect(accept(quote.db, signed(quote), NOW).ok).toBe(true);
    expect(accept(second, { ...signed(quote), name: "Somebody Else" }, NOW)).toMatchObject({ ok: false, reason: "accepted" });
    expect(() => second.tx(() => { second.run("DELETE FROM link"); throw new Error("stop"); })).toThrow("stop");
    expect(second.one("SELECT count(*) AS n FROM link")).toEqual({ n: 1 });
    quote.db.close(); second.close();
  } finally {
    rmSync(folder, { recursive: true });
  }
});
