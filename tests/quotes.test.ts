import { describe, expect, test } from "vitest";
import type { Db } from "@/lib/db";
import { ask, choose, countVisit, currentVersion, draftOf, findQuote, makeLink, openLink, openLinks, saveDraft, sendDraft, stopLinks, versionsOf } from "@/lib/quotes";
import { addDays } from "@/lib/time";
import { hashToken, newToken } from "@/lib/tokens";
import { at, DRAFT, NOW, office, sentQuote } from "./kit";

describe("private links", () => {
  test("the database holds the hash and never the link", async () => {
    const { db, token } = await sentQuote();
    const dump = JSON.stringify(await Promise.all(["link", "quote", "version", "activity", "outbox", "message", "customer", "workspace"].map((table) => db.all(`SELECT * FROM ${table}`))));
    expect(dump).toContain(hashToken(token));
    expect(dump).not.toContain(token);
  });
  test("a link is 43 random characters", () => {
    expect(newToken()).toMatch(/^[\w-]{43}$/);
    expect(new Set(Array.from({ length: 1000 }, newToken)).size).toBe(1000);
  });
  test.each([["another random one", newToken()], ["the hash itself", hashToken("x")], ["empty", ""], ["too long", "a".repeat(5000)], ["SQL", "' OR 1=1 --"]])("a guessed link opens nothing: %s", async (_, guess) => {
    const { db } = await sentQuote();
    expect(await openLink(db, guess, NOW)).toMatchObject({ ok: false, reason: "unknown" });
  });
  test("one changed character opens nothing", async () => {
    const { db, token } = await sentQuote();
    for (const spot of [0, 21, 41]) expect((await openLink(db, token.slice(0, spot) + (token[spot] === "A" ? "B" : "A") + token.slice(spot + 1), NOW)).ok).toBe(false);
  });
  test("a link ends 30 days after the offer", async () => {
    const { db, token } = await sentQuote();
    expect((await openLink(db, token, addDays(DRAFT.endsAt, 29))).ok).toBe(true);
    expect(await openLink(db, token, addDays(DRAFT.endsAt, 30))).toMatchObject({ ok: false, reason: "ended" });
  });
  test("the owner can stop every link of a quote", async () => {
    const { db, token, quoteId } = await sentQuote();
    const other = await makeLink(db, quoteId, NOW);
    expect(await openLinks(db, quoteId, NOW)).toBe(2);
    expect(await stopLinks(db, quoteId, NOW)).toBe(2);
    for (const one of [token, other]) expect(await openLink(db, one, NOW)).toMatchObject({ ok: false, reason: "ended" });
    expect((await openLink(db, await makeLink(db, quoteId, NOW), NOW)).ok).toBe(true);
  });
  test("another workspace doesn't find the quote", async () => {
    const { db, quoteId, workspaceId } = await sentQuote();
    expect((await findQuote(db, quoteId, workspaceId))?.title).toBe("New roof");
    expect(await findQuote(db, quoteId, "somebody-else")).toBeUndefined();
  });
});

describe("options and totals", () => {
  test("the server adds up its own lines", async () => {
    const { db, token, version, guards, skylight } = await sentQuote();
    expect(await choose(db, token, version.id, [], NOW)).toMatchObject({ ok: true, total: 918950 });
    expect(await choose(db, token, version.id, [guards], NOW)).toMatchObject({ ok: true, total: 918950 + 129500 });
    expect(await choose(db, token, version.id, [guards, skylight, skylight], NOW)).toMatchObject({ ok: true, total: 918950 + 129500 + 118000 });
    expect((await currentVersion(db, version.quoteId))!.chosen.sort()).toEqual([guards, skylight].sort());
  });
  test("a required line, an invented line and a line of another quote are refused", async () => {
    const home = await office(), one = await sentQuote({}, home), two = await sentQuote({}, home);
    for (const id of [one.version.lines[0].id, "invented", two.guards]) expect(await choose(home.db, one.token, one.version.id, [id], NOW)).toMatchObject({ ok: false, reason: "options" });
    expect((await currentVersion(home.db, one.quoteId))!.chosen).toEqual([]);
  });
  test("nothing can be chosen after the last day", async () => {
    const { db, token, version, guards } = await sentQuote();
    expect((await choose(db, token, version.id, [guards], new Date(DRAFT.endsAt.getTime() - 1))).ok).toBe(true);
    expect(await choose(db, token, version.id, [], DRAFT.endsAt)).toMatchObject({ ok: false, reason: "expired" });
  });
  test("ticking back and forth leaves one entry in the timeline", async () => {
    const { db, token, version, guards, skylight } = await sentQuote();
    for (const [index, chosen] of [[guards], [guards, skylight], [skylight]].entries()) await choose(db, token, version.id, chosen, at(index));
    expect((await db.all<{ detail: string }>("SELECT detail FROM activity WHERE kind = 'chose'")).map(({ detail }) => JSON.parse(detail))).toEqual([{ options: ["Skylight"], total: 918950 + 118000 }]);
  });
});

describe("versions", () => {
  test("a new version replaces the old one, and the same link shows it", async () => {
    const { db, quoteId, token, version, guards } = await sentQuote();
    await saveDraft(db, quoteId, { ...DRAFT, lines: [{ ...DRAFT.lines[0], unitCents: 40000 }] }, at(5));
    expect((await currentVersion(db, quoteId))!.number).toBe(1);
    expect(await sendDraft(db, quoteId, at(6))).toEqual({ ok: true, number: 2 });
    expect((await versionsOf(db, quoteId)).map(({ number, state }) => [number, state])).toEqual([[2, "sent"], [1, "replaced"]]);
    expect(await openLink(db, token, at(7))).toEqual({ ok: true, quoteId });
    expect(await choose(db, token, version.id, [guards], at(7))).toMatchObject({ ok: false, reason: "replaced" });
  });
  test("the database refuses to change a version that was sent", async () => {
    const { db, version, quoteId } = await sentQuote();
    await expect(db.run("UPDATE line SET unit_cents = 1 WHERE version_id = ?", version.id)).rejects.toThrow("locked");
    await expect(db.run("DELETE FROM line WHERE version_id = ?", version.id)).rejects.toThrow("locked");
    await expect(db.run("INSERT INTO line (id, version_id, position, name, detail, unit, hundredths, unit_cents, optional) VALUES ('x', ?, 9, '', '', '', 1, 1, 0)", version.id)).rejects.toThrow("locked");
    await expect(db.run("UPDATE version SET deposit_percent = 100 WHERE id = ?", version.id)).rejects.toThrow("locked");
    await expect(db.run("UPDATE version SET state = 'draft' WHERE id = ?", version.id)).rejects.toThrow("locked");
    await expect(db.run("INSERT INTO version (id, quote_id, number, state, scope, exclusions, deposit_percent, ends_at, created_at) VALUES ('y', ?, 9, 'sent', '', '[]', 30, '', '')", quoteId)).rejects.toThrow(/unique/i);
  });
  test("a draft can be written again and again", async () => {
    const { db, quoteId } = await sentQuote();
    await saveDraft(db, quoteId, DRAFT, NOW);
    await saveDraft(db, quoteId, { ...DRAFT, scope: "Changed." }, NOW);
    expect(await draftOf(db, quoteId)).toMatchObject({ number: 2, scope: "Changed." });
  });
  test("an empty quote and one that has already ended can't be sent", async () => {
    const { db, quoteId } = await sentQuote();
    await saveDraft(db, quoteId, { ...DRAFT, lines: DRAFT.lines.slice(2) }, NOW);
    expect(await sendDraft(db, quoteId, NOW)).toMatchObject({ ok: false, reason: "empty" });
    await saveDraft(db, quoteId, { ...DRAFT, endsAt: NOW }, NOW);
    expect(await sendDraft(db, quoteId, NOW)).toMatchObject({ ok: false, reason: "expired" });
    expect((await currentVersion(db, quoteId))!.number).toBe(1);
  });
});

describe("visits and messages", () => {
  const kinds = async (db: Db) => (await db.all<{ kind: string }>("SELECT kind FROM activity ORDER BY seq")).map(({ kind }) => kind);
  test("a visit counts once in half an hour", async () => {
    const { db, token } = await sentQuote();
    for (const minute of [0, 5, 29, 31]) await countVisit(db, token, at(minute));
    expect(await kinds(db)).toEqual(["sent", "opened", "opened"]);
  });
  test("a guessed link leaves no trace", async () => {
    const { db } = await sentQuote();
    await countVisit(db, newToken(), NOW);
    expect(await kinds(db)).toEqual(["sent"]);
  });
  test("messages are kept, and an empty, long or 21st one isn't", async () => {
    const { db, token } = await sentQuote();
    expect(await ask(db, token, "question", "  ", NOW)).toMatchObject({ ok: false });
    expect(await ask(db, token, "question", "a".repeat(1001), NOW)).toMatchObject({ ok: false });
    for (let n = 0; n < 20; n++) expect((await ask(db, token, "change", `Message ${n}`, at(n))).ok).toBe(true);
    expect(await ask(db, token, "question", "One more", at(30))).toMatchObject({ ok: false, reason: "limit" });
    expect((await ask(db, token, "question", "The next day", at(1460))).ok).toBe(true);
  });
});
