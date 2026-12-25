import { z } from "zod";
import { type Order, PaymentError, type Provider } from "./provider";

// Two calls are all we need, made directly. The order of the fields follows https://docs.stripe.com/api/checkout/sessions/create
const API_VERSION = "2026-12-16.endive";
const Session = z.object({ id: z.string().startsWith("cs_"), url: z.url() });
const Refund = z.object({ id: z.string().startsWith("re_") });

/** Real Stripe, in test mode only. Never run against Stripe yet: there is no account. The tests use a stand-in server. */
export function stripe(key: string, origin = "https://api.stripe.com"): Provider {
  if (!/^[sr]k_test_/.test(key)) throw new Error("STRIPE_SECRET_KEY must be a test key. This is a concept project and takes no real money.");
  async function call(path: string, params: Record<string, string>, once: string): Promise<unknown> {
    const response = await fetch(`${origin}/v1/${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "stripe-version": API_VERSION, "idempotency-key": once },
      body: new URLSearchParams(params),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
    if (!response.ok) throw new PaymentError(data?.error?.message ?? `Stripe answered with ${response.status}.`);
    return data;
  }
  return {
    name: "stripe",
    async startCheckout(order: Order) {
      return Session.parse(await call("checkout/sessions", {
        mode: "payment",
        "line_items[0][quantity]": "1",
        "line_items[0][price_data][currency]": order.currency,
        "line_items[0][price_data][unit_amount]": String(order.cents),
        "line_items[0][price_data][product_data][name]": order.title,
        client_reference_id: order.paymentId,
        customer_email: order.email,
        "payment_intent_data[metadata][payment_id]": order.paymentId,
        expires_at: String(Math.floor(order.endsAt.getTime() / 1000)),
        success_url: order.successUrl,
        cancel_url: order.cancelUrl,
      }, `checkout-${order.paymentId}`));
    },
    async refund({ refundId, paymentId, chargeRef, cents }) {
      return Refund.parse(await call("refunds", {
        payment_intent: chargeRef, amount: String(cents), reason: "requested_by_customer",
        "metadata[payment_id]": paymentId, "metadata[refund_id]": refundId,
      }, `refund-${refundId}`));
    },
  };
}
