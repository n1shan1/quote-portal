import { z } from "zod";
import type { Db } from "../db";
import { shortMoney } from "../money";
import { note, post } from "../quotes";
import { newId } from "../tokens";

const Envelope = z.object({ id: z.string().min(1), type: z.string(), livemode: z.boolean(), data: z.object({ object: z.unknown() }) });
const Session = z.object({
  id: z.string(), client_reference_id: z.string().nullable(), payment_status: z.enum(["paid", "unpaid", "no_payment_required"]),
  amount_total: z.number().int().nullable(), currency: z.string().nullable(), payment_intent: z.string().nullable(),
});
const Intent = z.object({
  id: z.string(), metadata: z.record(z.string(), z.string()),
  last_payment_error: z.object({ code: z.string().nullish(), decline_code: z.string().nullish() }).nullish(),
});
const Refund = z.object({ id: z.string(), amount: z.number().int(), payment_intent: z.string().nullable(), status: z.string().nullable(), metadata: z.record(z.string(), z.string()).nullish() });

export type Payment = {
  id: string; quoteId: string; amountCents: number; currency: string; status: "open" | "processing" | "paid" | "failed" | "expired"; extra: number;
  provider: "simulated" | "stripe"; sessionId: string | null; sessionUrl: string | null; sessionEndsAt: string | null; chargeRef: string | null; failure: string | null; createdAt: string; paidAt: string | null;
};
export const PAYMENT = `id, quote_id AS "quoteId", amount_cents AS "amountCents", currency, status, extra, provider, session_id AS "sessionId", session_url AS "sessionUrl", session_ends_at AS "sessionEndsAt",
  charge_ref AS "chargeRef", failure, created_at AS "createdAt", paid_at AS "paidAt"`;

export type Outcome = "repeated" | "ignored" | "unknown" | "wrong mode" | "mismatch" | "paid" | "paid twice" | "already paid" | "waiting" | "declined" | "too late" | "failed" | "expired" | "refund pending" | "refunded" | "refund failed";

/** What the customer reads after a refused card. Stripe's reasons for theft or fraud are never passed on. */
export function declineText(code: string | null | undefined): string {
  if (code === "insufficient_funds") return "The bank says there isn't enough money on this card.";
  if (code === "expired_card") return "This card has expired.";
  if (code === "incorrect_cvc") return "The security code doesn't match this card.";
  return "The bank declined this card.";
}

/**
 * Applies one event of the payment company, in one transaction with the note that it was seen.
 * The same event twice, two events about the same thing, and events in the wrong order all end in the same state.
 * The caller has checked the signature.
 */
export async function applyEvent(db: Db, body: unknown, now: Date): Promise<Outcome> {
  const event = Envelope.parse(body);
  return await db.tx(async (db) => {
    if (!await db.run("INSERT INTO payment_event (id, type, outcome, received_at) VALUES (?, ?, 'open', ?) ON CONFLICT DO NOTHING", event.id, event.type, now.toISOString())) return "repeated";
    const outcome = event.livemode ? "wrong mode" : await apply(db, event.type, event.data.object, now);
    await db.run("UPDATE payment_event SET outcome = ? WHERE id = ?", outcome, event.id);
    return outcome;
  });
}

async function apply(db: Db, type: string, object: unknown, now: Date): Promise<Outcome> {
  const find = async (id: string | null | undefined) => id ? await db.one<Payment>(`SELECT ${PAYMENT} FROM payment WHERE id = ?`, id) : undefined;
  switch (type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = Session.parse(object), payment = await find(session.client_reference_id);
      if (!payment || (payment.sessionId && payment.sessionId !== session.id)) return "unknown";
      if (payment.status === "paid") return "already paid";
      if (session.payment_status !== "paid") {
        // Some payment methods need days. The money isn't there yet, so nothing is unlocked.
        if (payment.status !== "open") return "too late";
        await db.run("UPDATE payment SET status = 'processing' WHERE id = ?", payment.id);
        await note(db, payment.quoteId, "pay_waiting", "payments", { amount: payment.amountCents }, now);
        return "waiting";
      }
      return await settle(db, payment, session, now);
    }
    case "checkout.session.async_payment_failed":
    case "checkout.session.expired": {
      const session = Session.parse(object), payment = await find(session.client_reference_id);
      if (!payment || (payment.sessionId && payment.sessionId !== session.id)) return "unknown";
      if (payment.status !== "open" && payment.status !== "processing") return "too late";
      const failed = type.endsWith("failed");
      await db.run("UPDATE payment SET status = ?, failure = ? WHERE id = ?", failed ? "failed" : "expired", failed ? declineText(null) : payment.failure, payment.id);
      if (failed) await note(db, payment.quoteId, "pay_failed", "payments", { reason: declineText(null), amount: payment.amountCents }, now);
      return failed ? "failed" : "expired";
    }
    case "payment_intent.payment_failed": {
      const intent = Intent.parse(object), payment = await find(intent.metadata.payment_id);
      if (!payment) return "unknown";
      // The payment page stays open after a refused card, so a payment can come after a failure, and the failure can arrive after the payment.
      if (payment.status !== "open") return "too late";
      const reason = declineText(intent.last_payment_error?.decline_code ?? intent.last_payment_error?.code);
      await db.run("UPDATE payment SET failure = ? WHERE id = ?", reason, payment.id);
      await note(db, payment.quoteId, "pay_failed", "payments", { reason, amount: payment.amountCents }, now);
      return "declined";
    }
    case "refund.created":
    case "refund.updated":
    case "refund.failed":
      return await settleRefund(db, Refund.parse(object), now);
    default:
      return "ignored";
  }
}

async function settle(db: Db, payment: Payment, session: z.infer<typeof Session>, now: Date): Promise<Outcome> {
  if (session.amount_total !== payment.amountCents || session.currency !== payment.currency || !session.payment_intent) {
    await note(db, payment.quoteId, "pay_mismatch", "payments", { expected: payment.amountCents, got: session.amount_total }, now);
    return "mismatch";
  }
  const extra = !!await db.one("SELECT 1 FROM payment WHERE quote_id = ? AND status = 'paid' AND extra = 0", payment.quoteId);
  await db.run("UPDATE payment SET status = 'paid', extra = ?, charge_ref = ?, session_id = ?, failure = NULL, paid_at = ? WHERE id = ?", extra ? 1 : 0, session.payment_intent, session.id, now.toISOString(), payment.id);
  if (extra) {
    await note(db, payment.quoteId, "paid_twice", "payments", { amount: payment.amountCents }, now);
    return "paid twice";
  }
  await db.run("INSERT INTO job (quote_id, status, created_at) VALUES (?, 'ready', ?) ON CONFLICT DO NOTHING", payment.quoteId, now.toISOString());
  await note(db, payment.quoteId, "paid", "payments", { amount: payment.amountCents }, now);
  await post(db, payment.quoteId, "receipt", `Thank you. We received your deposit of ${shortMoney(payment.amountCents)}. Your receipt is on your quote page. We will call you to agree on a start day.`, now);
  return "paid";
}

// A refund only moves forward: pending, then succeeded. A bank can still send a succeeded refund back, so failed is the last word.
const RANK = { pending: 0, succeeded: 1, failed: 2 } as const;

async function settleRefund(db: Db, refund: z.infer<typeof Refund>, now: Date): Promise<Outcome> {
  const payment = refund.payment_intent ? await db.one<Payment>(`SELECT ${PAYMENT} FROM payment WHERE charge_ref = ?`, refund.payment_intent) : undefined;
  if (!payment) return "unknown";
  const status = refund.status === "succeeded" ? "succeeded" : refund.status === "failed" || refund.status === "canceled" ? "failed" : "pending";
  // Known by the company's number, or by ours when this event overtook the answer to our request.
  // One that was made in the company's own dashboard is new to us, and counts too.
  let known = await db.one<{ id: string; status: keyof typeof RANK }>("SELECT id, status FROM refund WHERE provider_id = ? OR (provider_id IS NULL AND id = ? AND payment_id = ?)", refund.id, refund.metadata?.refund_id ?? "", payment.id);
  if (!known) {
    known = { id: newId(), status: "pending" };
    await db.run("INSERT INTO refund (id, payment_id, provider_id, amount_cents, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)", known.id, payment.id, refund.id, refund.amount, now.toISOString());
  }
  await db.run("UPDATE refund SET provider_id = ? WHERE id = ?", refund.id, known.id);
  if (RANK[status] <= RANK[known.status]) return status === "pending" && known.status === "pending" ? "refund pending" : "too late";
  await db.run("UPDATE refund SET status = ?, settled_at = ? WHERE id = ?", status, now.toISOString(), known.id);
  await note(db, payment.quoteId, status === "succeeded" ? "refunded" : "refund_failed", "payments", { amount: refund.amount }, now);
  if (status === "failed") {
    // The money is ours again, so a job that this refund had cancelled could go on. The owner decides that.
    return "refund failed";
  }
  if (!payment.extra && await refundedCents(db, payment.id) >= payment.amountCents) await db.run("UPDATE job SET status = 'cancelled' WHERE quote_id = ?", payment.quoteId);
  await post(db, payment.quoteId, "refund", `We sent ${shortMoney(refund.amount)} back to your card. Banks usually need a few days to show it.`, now);
  return "refunded";
}

export const refundedCents = async (db: Db, paymentId: string) =>
  (await db.one<{ sum: number }>("SELECT coalesce(sum(amount_cents), 0) AS sum FROM refund WHERE payment_id = ? AND status = 'succeeded'", paymentId))!.sum;
/** Counts requests that are still on their way too, so two quick presses can't ask for more than was paid. */
export const refundAskedCents = async (db: Db, paymentId: string) =>
  (await db.one<{ sum: number }>("SELECT coalesce(sum(amount_cents), 0) AS sum FROM refund WHERE payment_id = ? AND status <> 'failed'", paymentId))!.sum;
