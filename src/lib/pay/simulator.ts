import { after } from "next/server";
import { randomBytes } from "node:crypto";
import { connection, type Db } from "../db";
import type { Schema } from "../schema";
import { siteUrl } from "../site";
import type { Order, Provider } from "./provider";
import { sign } from "./signature";

/**
 * A payment company for the demo. It keeps its own database, knows nothing about quotes, and reaches the app
 * the only way Stripe would: a signed request to the webhook address. Stripe's published test cards work here.
 */
const TABLES = /* sql */ `
CREATE TABLE IF NOT EXISTS secret (id INTEGER PRIMARY KEY CHECK (id = 1), value TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS session (
  id TEXT PRIMARY KEY, reference TEXT NOT NULL UNIQUE, cents INTEGER NOT NULL, currency TEXT NOT NULL, title TEXT NOT NULL, email TEXT NOT NULL,
  success_url TEXT NOT NULL, cancel_url TEXT NOT NULL, status TEXT NOT NULL, intent TEXT NOT NULL UNIQUE, ends_at TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS refund (id TEXT PRIMARY KEY, request TEXT NOT NULL UNIQUE, intent TEXT NOT NULL, cents INTEGER NOT NULL) STRICT;
`;
export const SIMULATOR: Schema = { tables: TABLES, fileRules: "", postgresRules: "" };
export const simulatorDb = () => connection("simulator", SIMULATOR);

export type SimSession = { id: string; reference: string; cents: number; currency: string; title: string; email: string; successUrl: string; cancelUrl: string; status: "open" | "complete" | "expired"; intent: string; endsAt: string };
const SESSION = `id, reference, cents, currency, title, email, success_url AS "successUrl", cancel_url AS "cancelUrl", status, intent, ends_at AS "endsAt"`;
export const sessionOf = (db: Db, id: string) => db.one<SimSession>(`SELECT ${SESSION} FROM session WHERE id = ?`, id);
const random = (prefix: string) => prefix + randomBytes(18).toString("hex");

/** Made up on first use, so there is no secret in the code. */
export async function simulatorSecret(db: Db): Promise<string> {
  await db.run("INSERT INTO secret (id, value) VALUES (1, ?) ON CONFLICT DO NOTHING", random("whsec_simulated_"));
  return (await db.one<{ value: string }>("SELECT value FROM secret WHERE id = 1"))!.value;
}

export type SimEvent = { id: string; object: "event"; api_version: string; created: number; livemode: false; type: string; data: { object: Record<string, unknown> } };
const event = (type: string, object: Record<string, unknown>, now: Date): SimEvent =>
  ({ id: random("evt_sim_"), object: "event", api_version: "2026-12-16.endive", created: Math.floor(now.getTime() / 1000), livemode: false, type, data: { object } });

export const sessionObject = (session: SimSession, paid: boolean) => ({
  id: session.id, object: "checkout.session", client_reference_id: session.reference, amount_total: session.cents, currency: session.currency,
  payment_status: paid ? "paid" : "unpaid", payment_intent: session.intent, status: session.status, mode: "payment",
});

/** Stripe's published test cards: https://docs.stripe.com/testing. The page compares them in the browser and sends only the name. */
export const CARDS = {
  works: { number: "4242424242424242", label: "Pays", decline: null },
  declined: { number: "4000000000000002", label: "Declined", decline: "generic_decline" },
  empty: { number: "4000000000009995", label: "Not enough money", decline: "insufficient_funds" },
} as const;
export type Card = keyof typeof CARDS;
/** How the message about the payment travels. "late" and "twice" both happen with real payment companies. */
export type Delivery = "normal" | "late" | "twice";

export function simulated(db: Db, deliver: (event: SimEvent) => Promise<unknown> = send): Provider {
  return {
    name: "simulated",
    async startCheckout(order: Order) {
      await db.run(`INSERT INTO session (id, reference, cents, currency, title, email, success_url, cancel_url, status, intent, ends_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)
        ON CONFLICT (reference) DO NOTHING`, random("cs_test_"), order.paymentId, order.cents, order.currency, order.title, order.email, order.successUrl, order.cancelUrl, random("pi_sim_"), order.endsAt.toISOString());
      const { id } = (await db.one<{ id: string }>("SELECT id FROM session WHERE reference = ?", order.paymentId))!;
      return { id, url: `/checkout/${id}` };
    },
    async refund({ refundId, paymentId, chargeRef, cents }) {
      await db.run("INSERT INTO refund (id, request, intent, cents) VALUES (?, ?, ?, ?) ON CONFLICT (request) DO NOTHING", random("re_sim_"), refundId, chargeRef, cents);
      const { id } = (await db.one<{ id: string }>("SELECT id FROM refund WHERE request = ?", refundId))!;
      const object = { id, object: "refund", amount: cents, currency: "usd", payment_intent: chargeRef, metadata: { payment_id: paymentId, refund_id: refundId } };
      const now = new Date();
      afterAnswer(() => deliver(event("refund.created", { ...object, status: "pending" }, now)).then(() => deliver(event("refund.updated", { ...object, status: "succeeded" }, now))));
      return { id };
    },
  };
}

/** Work that goes on after the visitor has the answer. Hosts such as Vercel stop a server at that point, unless they are told about it. */
function afterAnswer(work: () => Promise<unknown>) {
  try { after(work); } catch { void work(); } // Outside of a request, as in the unit tests, there is nothing to wait for.
}

export type PayResult = { ok: true; to: string } | { ok: false; message: string; gone?: true };

/** The customer pressed "Pay" on the payment page. */
export async function pay(db: Db, id: string, card: Card, delivery: Delivery, now: Date, deliver: (event: SimEvent) => Promise<unknown> = send): Promise<PayResult> {
  const session = await sessionOf(db, id);
  if (!session) return { ok: false, gone: true, message: "This payment page doesn't exist." };
  if (session.status === "complete") return { ok: true, to: session.successUrl };
  if (session.status === "expired" || new Date(session.endsAt) <= now) return { ok: false, gone: true, message: "This payment page has expired. Go back and start again." };
  const decline = CARDS[card].decline;
  if (decline) {
    await deliver(event("payment_intent.payment_failed", { id: session.intent, object: "payment_intent", amount: session.cents, metadata: { payment_id: session.reference }, last_payment_error: { code: "card_declined", decline_code: decline } }, now));
    return { ok: false, message: decline === "insufficient_funds" ? "There isn't enough money on this card. Try another one." : "Your card was declined. Try another one." };
  }
  if (!await db.run("UPDATE session SET status = 'complete' WHERE id = ? AND status = 'open'", id)) return { ok: true, to: session.successUrl };
  const paid = event("checkout.session.completed", sessionObject({ ...session, status: "complete" }, true), now);
  if (delivery === "late") afterAnswer(() => new Promise((done) => setTimeout(done, Number(process.env.SIMULATOR_LATE_MS) || 8000)).then(() => deliver(paid)));
  else await deliver(paid);
  if (delivery === "twice") await deliver(paid);
  return { ok: true, to: session.successUrl };
}

/** Sends an event to the real webhook address, signed. Tries again when the app doesn't answer with success, with a new signature each time. */
export async function send(event: SimEvent, waits = [0, 500, 3000]): Promise<boolean> {
  const body = JSON.stringify(event), secret = await simulatorSecret(simulatorDb());
  for (const wait of waits) {
    if (wait) await new Promise((done) => setTimeout(done, wait));
    try {
      const response = await fetch(`${siteUrl()}/api/stripe/webhook`, { method: "POST", body, headers: { "content-type": "application/json", "stripe-signature": sign(body, secret, new Date()) }, cache: "no-store", signal: AbortSignal.timeout(10_000) });
      if (response.ok) return true;
    } catch (error) {
      console.error("The simulated payment company couldn't reach the webhook.", error);
    }
  }
  return false;
}
