import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { accept, acceptanceOf, fingerprintOf, matches } from "@/lib/accept";
import { choose, currentVersion, draftOf, openLink, saveDraft, sendDraft } from "@/lib/quotes";
import { SCHEMA } from "@/lib/schema";
import { addDays } from "@/lib/time";
import { newToken } from "@/lib/tokens";
import { at, DRAFT, NOW, office, openTest, POSTGRES, sentQuote } from "./kit";

const signed = (quote: Awaited<ReturnType<typeof sentQuote>>, chosen: string[] = []) =>
  ({ token: quote.token, versionId: quote.version.id, chosen, shownTotal: quote.price(...chosen), name: "Dana Whitfield", agreed: true });

describe("accepting a quote", () => {
  test("keeps the version, the options, the name, the time, the sentence and the price", async () => {
    const quote = await sentQuote(), done = await accept(quote.db, signed(quote, [quote.guards]), at(10));
    expect(done).toMatchObject({ ok: true, acceptance: { versionId: quote.version.id, name: "Dana Whitfield", acceptedAt: at(10).toISOString(), totalCents: 1048450, depositCents: 314535 } });
    const kept = (await acceptanceOf(quote.db, quote.quoteId))!;
    expect(kept.consent).toBe("I accept version 1 of quote 1001 from Harrow & Pike Roofing for $10,484.50, with a deposit of $3,145.35. Typing my name here counts as my signature.");
    expect(JSON.parse(kept.record)).toMatchObject({ quote: 1001, version: 1, totalCents: 1048450, name: "Dana Whitfield", lines: [{ name: "Shingles" }, { name: "Permit" }, { name: "Gutter guards", optional: true }] });
    expect(await currentVersion(quote.db, quote.quoteId)).toMatchObject({ state: "accepted", chosen: [quote.guards] });
    expect(await matches(quote.db, quote.quoteId)).toBe(true);
  });
  test("a price changed in the browser stops the acceptance and never becomes the price", async () => {
    const quote = await sentQuote();
    for (const shownTotal of [1, 0, -5, quote.price() - 1, quote.price() + 1, Number.NaN]) expect(await accept(quote.db, { ...signed(quote), shownTotal }, NOW)).toMatchObject({ ok: false, reason: "total" });
    expect(await acceptanceOf(quote.db, quote.quoteId)).toBeUndefined();
  });
  test("options that are hidden from the price are refused", async () => {
    const quote = await sentQuote();
    expect(await accept(quote.db, { ...signed(quote), chosen: [quote.guards] }, NOW)).toMatchObject({ ok: false, reason: "total" });
    expect(await accept(quote.db, { ...signed(quote), chosen: ["free-roof"] }, NOW)).toMatchObject({ ok: false, reason: "options" });
  });
  test("an expired quote can't be accepted, not even a millisecond late", async () => {
    const quote = await sentQuote();
    expect(await accept(quote.db, signed(quote), DRAFT.endsAt)).toMatchObject({ ok: false, reason: "expired" });
    expect(await accept(quote.db, signed(quote), addDays(DRAFT.endsAt, 60))).toMatchObject({ ok: false, reason: "ended" });
    expect((await accept(quote.db, signed(quote), new Date(DRAFT.endsAt.getTime() - 1))).ok).toBe(true);
  });
  test("a replaced quote can't be accepted, although the page is still open", async () => {
    const quote = await sentQuote();
    await saveDraft(quote.db, quote.quoteId, DRAFT, at(1));
    await sendDraft(quote.db, quote.quoteId, at(2));
    expect(await accept(quote.db, signed(quote), at(3))).toMatchObject({ ok: false, reason: "replaced" });
    expect((await accept(quote.db, { ...signed(quote), versionId: (await currentVersion(quote.db, quote.quoteId))!.id }, at(4))).ok).toBe(true);
  });
  test("a guessed link, a version of another quote and a closed quote can't be accepted", async () => {
    const home = await office(), quote = await sentQuote({}, home), other = await sentQuote({}, home);
    expect(await accept(home.db, { ...signed(quote), token: newToken() }, NOW)).toMatchObject({ ok: false, reason: "unknown" });
    expect(await accept(home.db, { ...signed(quote), versionId: other.version.id }, NOW)).toMatchObject({ ok: false, reason: "replaced" });
    await home.db.run("UPDATE quote SET closed_at = ? WHERE id = ?", NOW.toISOString(), quote.quoteId);
    expect(await accept(home.db, signed(quote), NOW)).toMatchObject({ ok: false, reason: "closed" });
  });
  test("a name and the tick are needed", async () => {
    const quote = await sentQuote();
    for (const name of ["", " ", "D", "12 34", "x".repeat(81)]) expect(await accept(quote.db, { ...signed(quote), name }, NOW)).toMatchObject({ ok: false, reason: "name" });
    expect(await accept(quote.db, { ...signed(quote), agreed: false }, NOW)).toMatchObject({ ok: false, reason: "consent" });
  });
});

describe("after the acceptance", () => {
  test("pressing twice accepts once, and another name can't take over", async () => {
    const quote = await sentQuote(), first = await accept(quote.db, signed(quote), NOW), second = await accept(quote.db, signed(quote), at(1));
    expect(second).toEqual(first);
    expect(await accept(quote.db, { ...signed(quote), name: "Somebody Else" }, at(2))).toMatchObject({ ok: false, reason: "accepted" });
    expect(await quote.db.one("SELECT count(*) AS n FROM acceptance")).toEqual({ n: 1 });
    expect(await quote.db.one("SELECT count(*) AS n FROM activity WHERE kind = 'accepted'")).toEqual({ n: 1 });
  });
  test("nothing about it can change any more", async () => {
    const quote = await sentQuote();
    await accept(quote.db, signed(quote, [quote.guards]), NOW);
    expect(await choose(quote.db, quote.token, quote.version.id, [], NOW)).toMatchObject({ ok: false, reason: "accepted" });
    for (const sql of ["UPDATE acceptance SET total_cents = 1", "UPDATE acceptance SET name = 'x'", "DELETE FROM acceptance", "DELETE FROM choice", "UPDATE version SET state = 'replaced'", "UPDATE version SET state = 'sent'", "UPDATE line SET unit_cents = 1"])
      await expect(quote.db.run(sql), sql).rejects.toThrow("locked");
    expect(await matches(quote.db, quote.quoteId)).toBe(true);
  });
  test("a draft in progress is dropped, and no new version can be sent", async () => {
    const quote = await sentQuote();
    await saveDraft(quote.db, quote.quoteId, DRAFT, NOW);
    await accept(quote.db, signed(quote), NOW);
    expect(await draftOf(quote.db, quote.quoteId)).toBeUndefined();
    await saveDraft(quote.db, quote.quoteId, DRAFT, NOW);
    expect(await sendDraft(quote.db, quote.quoteId, NOW)).toMatchObject({ ok: false, reason: "accepted" });
  });
  test("the link keeps working for half a year", async () => {
    const quote = await sentQuote();
    await accept(quote.db, signed(quote), NOW);
    expect((await openLink(quote.db, quote.token, addDays(NOW, 179))).ok).toBe(true);
    expect((await openLink(quote.db, quote.token, addDays(NOW, 181))).ok).toBe(false);
  });
  test("the fingerprint notices a changed copy", async () => {
    const quote = await sentQuote();
    await accept(quote.db, signed(quote), NOW);
    const { record, fingerprint } = (await acceptanceOf(quote.db, quote.quoteId))!;
    expect(fingerprintOf(record)).toBe(fingerprint);
    expect(fingerprintOf(record.replace("918950", "918951"))).not.toBe(fingerprint);
  });
  test("a whole workspace can still be removed", async () => {
    const quote = await sentQuote();
    await accept(quote.db, signed(quote, [quote.guards]), NOW);
    await quote.db.run("DELETE FROM workspace");
    for (const table of ["quote", "version", "line", "choice", "acceptance", "link", "activity"]) expect(await quote.db.one(`SELECT count(*) AS n FROM ${table}`), table).toEqual({ n: 0 });
  });
});

describe("two connections to one database", () => {
  const folder = mkdtempSync(join(tmpdir(), "counterfoil-"));
  afterAll(() => rmSync(folder, { recursive: true }));
  const pair = async () => {
    const id = `pair_${randomUUID().replaceAll("-", "")}`, place = POSTGRES ? id : join(folder, `${id}.db`);
    return { quote: await sentQuote({}, await office(openTest(SCHEMA, place))), second: openTest(SCHEMA, place) };
  };
  test("can't both accept, and a failed step leaves nothing behind", async () => {
    const { quote, second } = await pair();
    expect((await accept(quote.db, signed(quote), NOW)).ok).toBe(true);
    expect(await accept(second, { ...signed(quote), name: "Somebody Else" }, NOW)).toMatchObject({ ok: false, reason: "accepted" });
    await expect(second.tx(async (db) => { await db.run("DELETE FROM link"); throw new Error("stop"); })).rejects.toThrow("stop");
    expect(await second.one("SELECT count(*) AS n FROM link")).toEqual({ n: 1 });
  });
  test("ten people accept in the same moment, and one of them has", async () => {
    const { quote } = await pair();
    const answers = await Promise.all(Array.from({ length: 10 }, (_, n) => accept(quote.db, { ...signed(quote), name: `Person ${n}` }, NOW)));
    expect(answers.filter(({ ok }) => ok)).toHaveLength(1);
    expect(await quote.db.one("SELECT count(*) AS n FROM activity WHERE kind = 'accepted'")).toEqual({ n: 1 });
  });
  test("what a transaction hasn't finished is invisible to everybody else", async () => {
    const { quote } = await pair();
    let seen: Promise<{ n: number } | undefined> | undefined;
    await expect(quote.db.tx(async (db) => {
      await db.run("DELETE FROM link");
      seen = quote.db.one("SELECT count(*) AS n FROM link");
      throw new Error("stop");
    })).rejects.toThrow("stop");
    expect(await seen).toEqual({ n: 1 });
  });
});
