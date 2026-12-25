/** What the app needs from a payment company. Two exist: Stripe, and a stand-in that behaves like it. */
export interface Provider {
  name: "simulated" | "stripe";
  /** Opens a payment page. The same `paymentId` always leads to the same page, never to a second charge. */
  startCheckout(order: Order): Promise<{ id: string; url: string }>;
  /** Asks for money to go back. The answer only says that the request arrived. The webhook says how it ended. */
  refund(request: { refundId: string; paymentId: string; chargeRef: string; cents: number }): Promise<{ id: string }>;
}
export type Order = { paymentId: string; cents: number; currency: "usd"; title: string; email: string; successUrl: string; cancelUrl: string; endsAt: Date };

export class PaymentError extends Error {}
