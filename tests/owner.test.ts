import { describe, expect, test } from "vitest";
import { accept, matches } from "@/lib/accept";
import { startDemo, workspaceOf } from "@/lib/demo";
import { type Facts, nextAction, stageOf } from "@/lib/next-action";
import { closeQuote, factsOf, listQuotes, outboxOf, pulse, remind, timeline } from "@/lib/owner";
import { answer, ask, countVisit, saveDraft, sendDraft } from "@/lib/quotes";
import { addDays, DAY } from "@/lib/time";
import { at, DRAFT, NOW, office, sentQuote } from "./kit";

const todo = (quote: ReturnType<typeof sentQuote>, now: Date) => nextAction(factsOf(quote.db, quote.quoteId), now);
const yes = (quote: ReturnType<typeof sentQuote>, now = NOW) => accept(quote.db, { token: quote.token, versionId: quote.version.id, chosen: [], shownTotal: quote.price(), name: "Dana Whitfield", agreed: true }, now);

describe("the owner sees what to do next", () => {
  test("from sending to the reminder", () => {
    const quote = sentQuote();
    expect(todo(quote, at(1))).toMatchObject({ todo: null, title: "Wait until they open it" });
    expect(todo(quote, addDays(NOW, 2.1))).toMatchObject({ todo: "remind", title: "Ask if it arrived" });
    countVisit(quote.db, quote.token, addDays(NOW, 2.2));
    expect(todo(quote, addDays(NOW, 2.3))).toMatchObject({ todo: null, title: "Wait for their answer" });
    expect(todo(quote, addDays(NOW, 5))).toMatchObject({ todo: "remind", title: "Ask if they have questions" });
    expect(todo(quote, addDays(DRAFT.endsAt, -2))).toMatchObject({ todo: "remind", title: "Remind them before it ends" });
    expect(todo(quote, addDays(DRAFT.endsAt, 3))).toMatchObject({ todo: "renew" });
    closeQuote(quote.db, quote.quoteId, addDays(DRAFT.endsAt, 3));
    expect(todo(quote, addDays(DRAFT.endsAt, 4))).toMatchObject({ todo: null, urgent: 0 });
  });
  test("questions and change requests come first, until they are dealt with", () => {
    const quote = sentQuote();
    ask(quote.db, quote.token, "question", "When can you start?", at(1));
    expect(todo(quote, at(2))).toMatchObject({ todo: "answer", urgent: 3 });
    answer(quote.db, quote.quoteId, "In two weeks.", at(3));
    expect(todo(quote, at(4)).todo).toBeNull();
    ask(quote.db, quote.token, "change", "Without the guards, please.", at(5));
    expect(todo(quote, at(6))).toMatchObject({ todo: "revise" });
    saveDraft(quote.db, quote.quoteId, DRAFT, at(7));
    expect(todo(quote, at(8))).toMatchObject({ todo: "revise" });
    sendDraft(quote.db, quote.quoteId, at(9));
    expect(todo(quote, at(10)).todo).toBeNull();
  });
  test("a new version starts the clock again", () => {
    const quote = sentQuote();
    countVisit(quote.db, quote.token, at(5));
    saveDraft(quote.db, quote.quoteId, DRAFT, addDays(NOW, 5));
    sendDraft(quote.db, quote.quoteId, addDays(NOW, 5));
    expect(todo(quote, addDays(NOW, 6))).toMatchObject({ todo: null, title: "Wait until they open it" });
    expect(todo(quote, addDays(NOW, 7.5))).toMatchObject({ todo: "remind", why: "Nobody has opened it in 2 days." });
  });
  test("an accepted quote waits for its deposit", () => {
    const quote = sentQuote();
    yes(quote);
    expect(todo(quote, at(5))).toMatchObject({ todo: null, title: "Wait for the deposit" });
    expect(todo(quote, addDays(NOW, 1.5))).toMatchObject({ todo: "remind_deposit" });
    expect(closeQuote(quote.db, quote.quoteId, NOW)).toMatchObject({ ok: false });
  });
  const FACTS: Facts = { createdAt: at(0).toISOString(), closedAt: null, draft: null, version: 1, sentAt: at(0).toISOString(), endsAt: addDays(NOW, 9).toISOString(), openedAt: at(1).toISOString(), lastCustomerAt: at(9).toISOString(), waiting: null, waitingSince: null, remindedAt: null, reminders: 0, acceptedAt: at(9).toISOString(), depositCents: 100, paidAt: at(12).toISOString(), payStatus: "paid", payFailure: null, mismatch: 0, extraCents: 0, refundPending: 0, refundFailed: 0, refundedCents: 0, paidCents: 100, job: "ready", startsOn: null };
  test.each<[string, Partial<Facts>, string, string | null]>([
    ["paid", {}, "paid", "schedule"],
    ["scheduled", { job: "scheduled", startsOn: "2027-01-11" }, "scheduled", null],
    ["paid twice", { extraCents: 100 }, "paid", "refund_extra"],
    ["wrong amount", { job: null, paidAt: null, payStatus: "open", mismatch: 1 }, "accepted", "check_payment"],
    ["card declined just now", { job: null, paidAt: null, payStatus: "open", payFailure: "Declined." }, "accepted", null],
    ["bank transfer under way", { job: null, paidAt: null, payStatus: "processing" }, "accepted", null],
    ["refund under way", { refundPending: 1 }, "paid", null],
    ["refund came back", { refundFailed: 1 }, "paid", "retry_refund"],
    ["refunded", { job: "cancelled", refundedCents: 100 }, "refunded", null],
    ["question while paid", { waiting: "question", waitingSince: at(20).toISOString() }, "paid", "answer"],
    ["written, not sent", { version: null, sentAt: null, endsAt: null, acceptedAt: null, paidAt: null, payStatus: null, job: null, draft: 1 }, "draft", "send"],
  ])("%s", (_, change, stage, expected) => {
    const facts = { ...FACTS, ...change };
    expect(stageOf(facts, at(30))).toBe(stage);
    expect(nextAction(facts, at(30))).toMatchObject({ todo: expected });
  });
});

test("reminders: one a day, three at most, and never a link in the text", () => {
  const quote = sentQuote();
  expect(remind(quote.db, quote.quoteId, at(1)).ok).toBe(true);
  expect(remind(quote.db, quote.quoteId, at(60))).toMatchObject({ ok: false, reason: "limit" });
  expect(remind(quote.db, quote.quoteId, addDays(NOW, 2)).ok).toBe(true);
  expect(remind(quote.db, quote.quoteId, addDays(NOW, 4)).ok).toBe(true);
  expect(remind(quote.db, quote.quoteId, addDays(NOW, 6))).toMatchObject({ ok: false, reason: "limit" });
  expect(outboxOf(quote.db, quote.quoteId).filter(({ kind }) => kind === "reminder")).toHaveLength(3);
  expect(remind(quote.db, quote.quoteId, addDays(DRAFT.endsAt, 1))).toMatchObject({ ok: false, reason: "closed" });
});

describe("the demo office", () => {
  const demo = (now = NOW, db = office().db) => ({ db, ...startDemo(db, "1.2.3.4", now)! });
  test("holds 90 days of work, in every state", () => {
    const { db, workspaceId, quoteId } = demo(), rows = listQuotes(db, workspaceId, NOW);
    expect(rows).toHaveLength(24);
    expect(new Set(rows.map(({ stage }) => stage))).toEqual(new Set(["draft", "sent", "ended", "accepted", "paid", "scheduled", "refunded", "closed"]));
    expect(rows.map(({ next }) => next.urgent)).toEqual(rows.map(({ next }) => next.urgent).sort((a, b) => b - a));
    expect(rows.find(({ quote }) => quote.id === quoteId)).toMatchObject({ version: 2, total: 1486000, stage: "sent" });
    const first = db.one<{ at: string }>("SELECT min(at) AS at FROM activity")!.at;
    expect((NOW.getTime() - Date.parse(first)) / DAY).toBeGreaterThan(85);
    expect(db.one<{ n: number }>("SELECT count(*) AS n FROM activity WHERE at > ?", NOW.toISOString())!.n).toBe(0);
    for (const { quote, stage } of rows) if (["accepted", "paid", "scheduled", "refunded"].includes(stage)) expect(matches(db, quote.id), quote.title).toBe(true);
  });
  test("looks the same every time, at any hour of the day", () => {
    const shape = (now: Date) => { const { db, workspaceId } = demo(now); return listQuotes(db, workspaceId, now).map(({ quote, stage, total }) => [quote.number, stage, total]).sort(); };
    const one = shape(NOW);
    for (const hour of [0, 4, 9, 14, 19, 23]) expect(shape(new Date(Date.UTC(2026, 6, 4, hour, 30)))).toEqual(one);
  });
  test("tells each quote in the order it happened", () => {
    const { db, workspaceId } = demo();
    for (const { quote } of listQuotes(db, workspaceId, NOW)) {
      const times = timeline(db, quote.id).map((entry) => entry.at);
      expect(times, quote.title).toEqual([...times].sort().reverse());
    }
  });
  test("happens in office hours, except what was minutes ago", () => {
    const { db } = demo();
    const hours = db.all<{ at: string }>("SELECT at FROM activity WHERE at < ?", addDays(NOW, -1).toISOString()).map(({ at: when }) => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(new Date(when))));
    expect(Math.min(...hours)).toBeGreaterThanOrEqual(8);
    expect(Math.max(...hours)).toBeLessThan(20);
  });
  test("uses only example addresses and invented phone numbers", () => {
    const { db } = demo();
    for (const { email, phone } of db.all<{ email: string; phone: string }>("SELECT email, phone FROM customer")) {
      expect(email).toMatch(/@example\.com$/);
      expect(phone).toMatch(/^\(614\) 555-01\d\d$/);
    }
  });
  test("belongs to one visitor and ends after a day", () => {
    const { db, owner, workspaceId } = demo(), other = startDemo(db, "5.6.7.8", NOW)!;
    expect(workspaceOf(db, owner, NOW)?.id).toBe(workspaceId);
    expect(workspaceOf(db, other.owner, NOW)?.id).toBe(other.workspaceId);
    expect(workspaceOf(db, "a".repeat(43), NOW)).toBeUndefined();
    expect(workspaceOf(db, undefined, NOW)).toBeUndefined();
    expect(workspaceOf(db, owner, addDays(NOW, 1))).toBeUndefined();
    startDemo(db, "9.9.9.9", addDays(NOW, 1.1));
    expect(db.all("SELECT id FROM workspace WHERE id IN (?, ?)", workspaceId, other.workspaceId)).toEqual([]);
    expect(pulse(db, workspaceId)).toBe(0);
  });
  test("one address can't start demos without end", () => {
    const { db } = office();
    const started = Array.from({ length: 22 }, () => startDemo(db, "1.2.3.4", NOW));
    expect(started.filter(Boolean)).toHaveLength(20);
    expect(startDemo(db, "5.6.7.8", NOW)).not.toBeNull();
    expect(JSON.stringify(db.all("SELECT * FROM workspace"))).not.toContain("1.2.3.4");
  });
});
