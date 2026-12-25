import type { Db } from "./db";
import { type Facts, type NextAction, nextAction, REMIND_GAP, REMINDERS, type Stage, stageOf } from "./next-action";
import { totals } from "./money";
import { currentVersion, type Customer, findQuote, note, post, type Quote, type Refusal, refuse, type Version } from "./quotes";
import { dateOf, showDay, showShortDay } from "./time";

const FACTS_AND_CUSTOMER = /* sql */ `
SELECT quote.id, quote.number, quote.title, quote.star, customer.name, customer.email, customer.phone, customer.address, quote.created_at AS "createdAt", quote.closed_at AS "closedAt",
  (SELECT number FROM version WHERE quote_id = quote.id AND state = 'draft') AS draft,
  current.number AS version, current.sent_at AS "sentAt", current.ends_at AS "endsAt",
  (SELECT min(at) FROM activity WHERE quote_id = quote.id AND actor = 'customer' AND at >= current.sent_at) AS "openedAt",
  (SELECT max(at) FROM activity WHERE quote_id = quote.id AND actor = 'customer') AS "lastCustomerAt",
  waiting.kind AS waiting, waiting.at AS "waitingSince",
  (SELECT max(at) FROM outbox WHERE quote_id = quote.id AND kind = 'reminder') AS "remindedAt",
  (SELECT count(*) FROM outbox WHERE quote_id = quote.id AND kind = 'reminder' AND at >= coalesce(acceptance.accepted_at, current.sent_at, '')) AS reminders,
  acceptance.accepted_at AS "acceptedAt", acceptance.deposit_cents AS "depositCents",
  paid.paid_at AS "paidAt", coalesce(paid.amount_cents, 0) AS "paidCents",
  (SELECT status FROM payment WHERE quote_id = quote.id AND extra = 0 ORDER BY status = 'paid' DESC, created_at DESC, seq DESC LIMIT 1) AS "payStatus",
  (SELECT failure FROM payment WHERE quote_id = quote.id AND extra = 0 ORDER BY status = 'paid' DESC, created_at DESC, seq DESC LIMIT 1) AS "payFailure",
  (SELECT count(*) FROM activity WHERE quote_id = quote.id AND kind = 'pay_mismatch') AS mismatch,
  (SELECT coalesce(sum(payment.amount_cents - coalesce((SELECT sum(amount_cents) FROM refund WHERE payment_id = payment.id AND status <> 'failed'), 0)), 0) FROM payment WHERE quote_id = quote.id AND extra = 1 AND status = 'paid') AS "extraCents",
  (SELECT count(*) FROM refund WHERE payment_id = paid.id AND status = 'pending') AS "refundPending",
  (SELECT count(*) FROM refund WHERE payment_id = paid.id AND status = 'failed') AS "refundFailed",
  (SELECT coalesce(sum(amount_cents), 0) FROM refund WHERE payment_id = paid.id AND status = 'succeeded') AS "refundedCents",
  job.status AS job, job.starts_on AS "startsOn"
FROM quote
JOIN customer ON customer.id = quote.customer_id
LEFT JOIN version AS current ON current.quote_id = quote.id AND current.state IN ('sent', 'accepted')
LEFT JOIN acceptance ON acceptance.quote_id = quote.id
LEFT JOIN payment AS paid ON paid.quote_id = quote.id AND paid.status = 'paid' AND paid.extra = 0
LEFT JOIN job ON job.quote_id = quote.id
-- The last message, when it is from the customer and the quote hasn't changed since.
LEFT JOIN message AS waiting ON waiting.seq = (SELECT max(seq) FROM message WHERE quote_id = quote.id) AND waiting.sender = 'customer'
  AND NOT (waiting.kind = 'change' AND current.state = 'sent' AND current.sent_at > waiting.at)`;

export const factsOf = async (db: Db, quoteId: string) => (await db.one<Facts>(`${FACTS_AND_CUSTOMER} WHERE quote.id = ?`, quoteId))!;

export type Row = { quote: Quote; stage: Stage; next: NextAction; total: number; version: number; at: string };

/** All quotes of the owner, the most urgent first and the newest first among equals. */
export async function listQuotes(db: Db, workspaceId: string, now: Date): Promise<Row[]> {
  // Four questions for the whole list, not four for each quote: a hosted database is a trip away.
  const all = await db.all<Facts & Customer & { id: string; number: number; title: string; star: number }>(
    `${FACTS_AND_CUSTOMER} WHERE quote.workspace_id = ? ORDER BY quote.number DESC`, workspaceId);
  const versions = await db.all<{ id: string; quoteId: string; number: number; percent: number }>(`SELECT version.id, quote_id AS "quoteId", version.number, deposit_percent AS percent
    FROM version JOIN quote ON quote.id = version.quote_id WHERE workspace_id = ? ORDER BY version.state = 'accepted' DESC, version.number DESC`, workspaceId);
  const lines = await db.all<{ id: string; versionId: string; hundredths: number; unitCents: number; optional: number }>(`SELECT line.id, version_id AS "versionId", hundredths, unit_cents AS "unitCents", optional
    FROM line JOIN version ON version.id = line.version_id JOIN quote ON quote.id = version.quote_id WHERE workspace_id = ?`, workspaceId);
  const chosen = (await db.all<{ id: string }>(`SELECT line_id AS id
    FROM choice JOIN version ON version.id = choice.version_id JOIN quote ON quote.id = version.quote_id WHERE workspace_id = ?`, workspaceId)).map(({ id }) => id);
  return all
    .map(({ name, email, phone, address, ...facts }) => {
      const shown = versions.find(({ quoteId }) => quoteId === facts.id);
      const own = lines.filter(({ versionId }) => versionId === shown?.id).map((line) => ({ ...line, optional: line.optional === 1 }));
      return {
        quote: { id: facts.id, workspaceId, number: facts.number, title: facts.title, star: facts.star === 1, createdAt: facts.createdAt, closedAt: facts.closedAt, customer: { name, email, phone, address } },
        stage: stageOf(facts, now), next: nextAction(facts, now), version: shown?.number ?? 0, total: totals(own, chosen, shown?.percent ?? 0).total,
        at: facts.waitingSince ?? facts.paidAt ?? facts.acceptedAt ?? facts.lastCustomerAt ?? facts.sentAt ?? facts.createdAt,
      };
    })
    .sort((a, b) => b.next.urgent - a.next.urgent || Number(b.quote.star) - Number(a.quote.star) || b.at.localeCompare(a.at));
}

export type Activity = { seq: number; kind: string; actor: "customer" | "owner" | "payments"; detail: Record<string, unknown>; at: string };
export const timeline = async (db: Db, quoteId: string): Promise<Activity[]> =>
  (await db.all<Omit<Activity, "detail"> & { detail: string }>("SELECT seq, kind, actor, detail, at FROM activity WHERE quote_id = ? ORDER BY seq DESC", quoteId))
    .map((row) => ({ ...row, detail: JSON.parse(row.detail) as Record<string, unknown> }));

/** Grows with everything that happens, so an open page knows when to ask again. */
export const pulse = async (db: Db, workspaceId: string) =>
  (await db.one<{ last: number }>("SELECT coalesce(max(seq), 0) AS last FROM activity WHERE workspace_id = ?", workspaceId))!.last;
export const customerPulse = async (db: Db, quoteId: string) =>
  (await db.one<{ last: number }>("SELECT coalesce(max(seq), 0) AS last FROM activity WHERE quote_id = ? AND actor <> 'customer'", quoteId))!.last;

export type Sent = { id: string; kind: string; body: string; at: string };
export const outboxOf = (db: Db, quoteId: string) => db.all<Sent>("SELECT id, kind, body, at FROM outbox WHERE quote_id = ? ORDER BY at DESC, seq DESC", quoteId);

export async function remind(db: Db, quoteId: string, now: Date): Promise<{ ok: true } | Refusal> {
  return await db.tx(async (db) => {
    const quote = (await findQuote(db, quoteId))!, facts = await factsOf(db, quoteId), stage = stageOf(facts, now);
    if (stage !== "sent" && stage !== "accepted") return refuse("closed", "There is nothing to remind the customer of.");
    if (facts.payStatus === "processing") return refuse("closed", "Their payment is on its way.");
    if (facts.reminders >= REMINDERS) return refuse("limit", "They have had three reminders. Call them instead.");
    if (facts.remindedAt && now.getTime() - Date.parse(facts.remindedAt) < REMIND_GAP) return refuse("limit", "They had a reminder in the last 24 hours. Give them a day.");
    const name = quote.customer.name.split(" ")[0];
    await post(db, quoteId, "reminder", stage === "accepted"
      ? `Hi ${name}, thank you for accepting quote ${quote.number}. We can plan your job as soon as the deposit is in. You can pay it on your quote page.`
      : `Hi ${name}, a short reminder: your quote for "${quote.title}" is good through ${showDay(facts.endsAt!)}. Reply on your quote page if you have questions.`, now);
    await note(db, quoteId, "reminded", "owner", { about: stage === "accepted" ? "deposit" : "quote" }, now);
    return { ok: true };
  });
}

export async function schedule(db: Db, quoteId: string, date: string, now: Date): Promise<{ ok: true } | Refusal> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || date <= dateOf(now)) return refuse("empty", "Choose a day after today.");
  return await db.tx(async (db) => {
    const facts = await factsOf(db, quoteId);
    if (facts.job !== "ready" && facts.job !== "scheduled") return refuse("closed", "A job can be scheduled once its deposit is paid.");
    await db.run("UPDATE job SET status = 'scheduled', starts_on = ? WHERE quote_id = ?", date, quoteId);
    await note(db, quoteId, "scheduled", "owner", { date }, now);
    await post(db, quoteId, "answer", `Your job starts on ${showShortDay(`${date}T12:00:00Z`)}. We will call the day before.`, now);
    return { ok: true };
  });
}

export async function closeQuote(db: Db, quoteId: string, now: Date): Promise<{ ok: true } | Refusal> {
  return await db.tx(async (db) => {
    if ((await factsOf(db, quoteId)).acceptedAt) return refuse("accepted", "An accepted quote can't be closed.");
    if (await db.run("UPDATE quote SET closed_at = ? WHERE id = ? AND closed_at IS NULL", now.toISOString(), quoteId)) await note(db, quoteId, "closed", "owner", {}, now);
    return { ok: true };
  });
}

/** What the draft form starts with: the draft, else a copy of the last version. */
export const editable = async (db: Db, quoteId: string, draft: Version | undefined) => draft ?? await currentVersion(db, quoteId);
