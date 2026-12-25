import type { Db } from "../db";
import { acceptanceOf } from "../accept";
import { shortMoney } from "../money";
import { findQuote, note, type Refusal, refuse } from "../quotes";
import { newId } from "../tokens";
import { PAYMENT, type Payment, refundAskedCents } from "./events";
import { PaymentError, type Provider } from "./provider";
import { simulated, simulatorDb, simulatorSecret } from "./simulator";
import { stripe } from "./stripe";

const stripeKey = () => process.env.STRIPE_SECRET_KEY || "";
export const usesStripe = () => stripeKey() !== "";

export const provider = (): Provider => usesStripe() ? stripe(stripeKey(), process.env.STRIPE_API_URL || undefined) : simulated(simulatorDb());

/** With Stripe switched on, the simulator's signature opens nothing. */
export async function webhookSecrets(): Promise<string[]> {
  if (!usesStripe()) return [await simulatorSecret(simulatorDb())];
  const secrets = (process.env.STRIPE_WEBHOOK_SECRET || "").split(",").map((secret) => secret.trim()).filter(Boolean);
  if (!secrets.length) throw new Error("STRIPE_WEBHOOK_SECRET is empty, so no payment could ever be confirmed.");
  return secrets;
}

export const paymentsOf = (db: Db, quoteId: string) => db.all<Payment>(`SELECT ${PAYMENT} FROM payment WHERE quote_id = ? ORDER BY created_at DESC, seq DESC`, quoteId);
export const depositOf = (db: Db, quoteId: string) => db.one<Payment>(`SELECT ${PAYMENT} FROM payment WHERE quote_id = ? AND status = 'paid' AND extra = 0`, quoteId);

const PAGE_MINUTES = 60;

/**
 * Opens the payment page for the deposit. The amount comes from the acceptance, never from the request.
 * While a page is open, everybody gets that same page, so two tabs can't pay twice.
 */
export async function startDeposit(db: Db, quoteId: string, company: Provider, urls: { success: string; cancel: string }, now: Date): Promise<{ ok: true; url: string } | Refusal> {
  const ready = await db.tx(async (db): Promise<{ ok: true; payment: Payment } | Refusal> => {
    const acceptance = await acceptanceOf(db, quoteId);
    if (!acceptance) return refuse("unknown", "Accept the quote first.");
    if (await depositOf(db, quoteId)) return refuse("accepted", "The deposit is already paid.");
    const open = await db.one<Payment>(`SELECT ${PAYMENT} FROM payment WHERE quote_id = ? AND status IN ('open', 'processing')`, quoteId);
    if (open?.status === "processing") return refuse("accepted", "Your payment is on its way. Please don't pay again.");
    if (open && open.provider === company.name && (!open.sessionEndsAt || new Date(open.sessionEndsAt) > now)) return { ok: true, payment: open };
    // The page ran out and its message hasn't come yet. If that payment is confirmed after all, it still counts.
    if (open) await db.run("UPDATE payment SET status = 'expired' WHERE id = ?", open.id);
    const id = newId();
    await db.run("INSERT INTO payment (id, quote_id, amount_cents, currency, status, provider, session_ends_at, created_at) VALUES (?, ?, ?, 'usd', 'open', ?, ?, ?)",
      id, quoteId, acceptance.depositCents, company.name, new Date(now.getTime() + PAGE_MINUTES * 60_000).toISOString(), now.toISOString());
    await note(db, quoteId, "pay_started", "customer", { amount: acceptance.depositCents }, now);
    return { ok: true, payment: (await db.one<Payment>(`SELECT ${PAYMENT} FROM payment WHERE id = ?`, id))! };
  });
  if (!ready.ok) return ready;
  const { payment } = ready;
  if (payment.sessionUrl) return { ok: true, url: payment.sessionUrl };
  const quote = (await findQuote(db, quoteId))!;
  const page = await company.startCheckout({
    paymentId: payment.id, cents: payment.amountCents, currency: "usd", title: `Deposit for quote ${quote.number}: ${quote.title}`, email: quote.customer.email,
    successUrl: urls.success, cancelUrl: urls.cancel, endsAt: new Date(payment.sessionEndsAt!),
  });
  await db.run("UPDATE payment SET session_id = ?, session_url = ? WHERE id = ?", page.id, page.url, payment.id);
  return { ok: true, url: page.url };
}

export async function askRefund(db: Db, quoteId: string, paymentId: string, cents: number, company: Provider, now: Date): Promise<{ ok: true } | Refusal> {
  const ready = await db.tx(async (db): Promise<{ ok: true; refundId: string; chargeRef: string } | Refusal> => {
    const payment = await db.one<Payment>(`SELECT ${PAYMENT} FROM payment WHERE id = ? AND quote_id = ?`, paymentId, quoteId);
    if (!payment || payment.status !== "paid" || !payment.chargeRef) return refuse("unknown", "There is no payment to refund.");
    if (payment.provider !== company.name) return refuse("unknown", "This payment was made with another payment company.");
    const left = payment.amountCents - await refundAskedCents(db, payment.id);
    if (left <= 0) return refuse("total", "The whole deposit was already sent back.");
    if (!Number.isSafeInteger(cents) || cents < 1 || cents > left) return refuse("total", `Choose an amount up to ${shortMoney(left)}.`);
    const refundId = newId();
    await db.run("INSERT INTO refund (id, payment_id, amount_cents, status, created_at) VALUES (?, ?, ?, 'pending', ?)", refundId, payment.id, cents, now.toISOString());
    await note(db, quoteId, "refund_asked", "owner", { amount: cents }, now);
    return { ok: true, refundId, chargeRef: payment.chargeRef };
  });
  if (!ready.ok) return ready;
  try {
    const { id } = await company.refund({ refundId: ready.refundId, paymentId, chargeRef: ready.chargeRef, cents });
    await db.run("UPDATE refund SET provider_id = ? WHERE id = ? AND provider_id IS NULL", id, ready.refundId);
    return { ok: true };
  } catch (error) {
    console.error("The refund request failed", error);
    // Without a clear no, the request may have arrived. It stays pending, and the webhook decides.
    if (!(error instanceof PaymentError)) return refuse("unknown", "The payment company didn't answer. If the refund arrived there, it shows up here by itself.");
    await db.tx(async (db) => {
      await db.run("UPDATE refund SET status = 'failed', settled_at = ? WHERE id = ? AND status = 'pending'", now.toISOString(), ready.refundId);
      await note(db, quoteId, "refund_failed", "payments", { amount: cents }, now);
    });
    return refuse("unknown", "The payment company didn't accept the refund. Nothing was sent back.");
  }
}
