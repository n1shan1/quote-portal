import { describe, expect, test } from "vitest";
import { ask, choose, countVisit, currentVersion, draftOf, findQuote, makeLink, openLink, openLinks, saveDraft, sendDraft, stopLinks, versionsOf } from "@/lib/quotes";
import { addDays } from "@/lib/time";
import { hashToken, newToken } from "@/lib/tokens";
import { at, DRAFT, NOW, office, sentQuote } from "./kit";

describe("private links", () => {
  test("the database holds the hash and never the link", () => {
    const { db, token } = sentQuote();
    const dump = JSON.stringify(["link", "quote", "version", "activity", "outbox", "message", "customer", "workspace"].map((table) => db.all(`SELECT * FROM ${table}`)));
    expect(dump).toContain(hashToken(token));
    expect(dump).not.toContain(token);
  });
  test("a link is 43 random characters", () => {
    expect(newToken()).toMatch(/^[\w-]{43}$/);
    expect(new Set(Array.from({ length: 1000 }, newToken)).size).toBe(1000);
  });
  test.each([["another random one", newToken()], ["the hash itself", hashToken("x")], ["empty", ""], ["too long", "a".repeat(5000)], ["SQL", "' OR 1=1 --"]])("a guessed link opens nothing: %s", (_, guess) => {
    const { db } = sentQuote();
    expect(openLink(db, guess, NOW)).toMatchObject({ ok: false, reason: "unknown" });
  });
  test("one changed character opens nothing", () => {
    const { db, token } = sentQuote();
    for (const spot of [0, 21, 41]) expect(openLink(db, token.slice(0, spot) + (token[spot] === "A" ? "B" : "A") + token.slice(spot + 1), NOW).ok).toBe(false);
  });
  test("a link ends 30 days after the offer", () => {
    const { db, token } = sentQuote();
    expect(openLink(db, token, addDays(DRAFT.endsAt, 29)).ok).toBe(true);
    expect(openLink(db, token, addDays(DRAFT.endsAt, 30))).toMatchObject({ ok: false, reason: "ended" });
  });
  test("the owner can stop every link of a quote", () => {
    const { db, token, quoteId } = sentQuote();
    const other = makeLink(db, quoteId, NOW);
    expect(openLinks(db, quoteId, NOW)).toBe(2);
    expect(stopLinks(db, quoteId, NOW)).toBe(2);
    for (const one of [token, other]) expect(openLink(db, one, NOW)).toMatchObject({ ok: false, reason: "ended" });
    expect(openLink(db, makeLink(db, quoteId, NOW), NOW).ok).toBe(true);
  });
  test("another workspace doesn't find the quote", () => {
    const { db, quoteId, workspaceId } = sentQuote();
    expect(findQuote(db, quoteId, workspaceId)?.title).toBe("New roof");
    expect(findQuote(db, quoteId, "somebody-else")).toBeUndefined();
  });
});

describe("options and totals", () => {
  test("the server adds up its own lines", () => {
    const { db, token, version, guards, skylight } = sentQuote();
    expect(choose(db, token, version.id, [], NOW)).toMatchObject({ ok: true, total: 918950 });
    expect(choose(db, token, version.id, [guards], NOW)).toMatchObject({ ok: true, total: 918950 + 129500 });
    expect(choose(db, token, version.id, [guards, skylight, skylight], NOW)).toMatchObject({ ok: true, total: 918950 + 129500 + 118000 });
    expect(currentVersion(db, version.quoteId)!.chosen.sort()).toEqual([guards, skylight].sort());
  });
  test("a required line, an invented line and a line of another quote are refused", () => {
    const home = office(), one = sentQuote({}, home), two = sentQuote({}, home);
    for (const id of [one.version.lines[0].id, "invented", two.guards]) expect(choose(home.db, one.token, one.version.id, [id], NOW)).toMatchObject({ ok: false, reason: "options" });
    expect(currentVersion(home.db, one.quoteId)!.chosen).toEqual([]);
  });
  test("nothing can be chosen after the last day", () => {
    const { db, token, version, guards } = sentQuote();
    expect(choose(db, token, version.id, [guards], new Date(DRAFT.endsAt.getTime() - 1)).ok).toBe(true);
    expect(choose(db, token, version.id, [], DRAFT.endsAt)).toMatchObject({ ok: false, reason: "expired" });
  });
  test("ticking back and forth leaves one entry in the timeline", () => {
    const { db, token, version, guards, skylight } = sentQuote();
    [[guards], [guards, skylight], [skylight]].forEach((chosen, index) => choose(db, token, version.id, chosen, at(index)));
    expect(db.all<{ detail: string }>("SELECT detail FROM activity WHERE kind = 'chose'").map(({ detail }) => JSON.parse(detail))).toEqual([{ options: ["Skylight"], total: 918950 + 118000 }]);
  });
});

describe("versions", () => {
  test("a new version replaces the old one, and the same link shows it", () => {
    const { db, quoteId, token, version, guards } = sentQuote();
    saveDraft(db, quoteId, { ...DRAFT, lines: [{ ...DRAFT.lines[0], unitCents: 40000 }] }, at(5));
    expect(currentVersion(db, quoteId)!.number).toBe(1);
    expect(sendDraft(db, quoteId, at(6))).toEqual({ ok: true, number: 2 });
    expect(versionsOf(db, quoteId).map(({ number, state }) => [number, state])).toEqual([[2, "sent"], [1, "replaced"]]);
    expect(openLink(db, token, at(7))).toEqual({ ok: true, quoteId });
    expect(choose(db, token, version.id, [guards], at(7))).toMatchObject({ ok: false, reason: "replaced" });
  });
  test("the database refuses to change a version that was sent", () => {
    const { db, version, quoteId } = sentQuote();
    expect(() => db.run("UPDATE line SET unit_cents = 1 WHERE version_id = ?", version.id)).toThrow("locked");
    expect(() => db.run("DELETE FROM line WHERE version_id = ?", version.id)).toThrow("locked");
    expect(() => db.run("INSERT INTO line (id, version_id, position, name, detail, unit, hundredths, unit_cents, optional) VALUES ('x', ?, 9, '', '', '', 1, 1, 0)", version.id)).toThrow("locked");
    expect(() => db.run("UPDATE version SET deposit_percent = 100 WHERE id = ?", version.id)).toThrow("locked");
    expect(() => db.run("UPDATE version SET state = 'draft' WHERE id = ?", version.id)).toThrow("locked");
    expect(() => db.run("INSERT INTO version (id, quote_id, number, state, scope, exclusions, deposit_percent, ends_at, created_at) VALUES ('y', ?, 9, 'sent', '', '[]', 30, '', '')", quoteId)).toThrow("UNIQUE");
  });
  test("a draft can be written again and again", () => {
    const { db, quoteId } = sentQuote();
    saveDraft(db, quoteId, DRAFT, NOW);
    saveDraft(db, quoteId, { ...DRAFT, scope: "Changed." }, NOW);
    expect(draftOf(db, quoteId)).toMatchObject({ number: 2, scope: "Changed." });
  });
  test("an empty quote and one that has already ended can't be sent", () => {
    const { db, quoteId } = sentQuote();
    saveDraft(db, quoteId, { ...DRAFT, lines: DRAFT.lines.slice(2) }, NOW);
    expect(sendDraft(db, quoteId, NOW)).toMatchObject({ ok: false, reason: "empty" });
    saveDraft(db, quoteId, { ...DRAFT, endsAt: NOW }, NOW);
    expect(sendDraft(db, quoteId, NOW)).toMatchObject({ ok: false, reason: "expired" });
    expect(currentVersion(db, quoteId)!.number).toBe(1);
  });
});

describe("visits and messages", () => {
  const kinds = (db: ReturnType<typeof office>["db"]) => db.all<{ kind: string }>("SELECT kind FROM activity ORDER BY seq").map(({ kind }) => kind);
  test("a visit counts once in half an hour", () => {
    const { db, token } = sentQuote();
    for (const minute of [0, 5, 29, 31]) countVisit(db, token, at(minute));
    expect(kinds(db)).toEqual(["sent", "opened", "opened"]);
  });
  test("a guessed link leaves no trace", () => {
    const { db } = sentQuote();
    countVisit(db, newToken(), NOW);
    expect(kinds(db)).toEqual(["sent"]);
  });
  test("messages are kept, and an empty, long or 21st one isn't", () => {
    const { db, token } = sentQuote();
    expect(ask(db, token, "question", "  ", NOW)).toMatchObject({ ok: false });
    expect(ask(db, token, "question", "a".repeat(1001), NOW)).toMatchObject({ ok: false });
    for (let n = 0; n < 20; n++) expect(ask(db, token, "change", `Message ${n}`, at(n)).ok).toBe(true);
    expect(ask(db, token, "question", "One more", at(30))).toMatchObject({ ok: false, reason: "limit" });
    expect(ask(db, token, "question", "The next day", at(1460)).ok).toBe(true);
  });
});
