import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { POST } from "@/app/api/stripe/webhook/route";
import { accept } from "@/lib/accept";
import { type Db, db as shared } from "@/lib/db";
import { openPostgres } from "@/lib/db-postgres";
import { askRefund, depositOf, paymentsOf, provider, startDeposit, webhookSecrets } from "@/lib/pay";
import { applyEvent } from "@/lib/pay/events";
import { PaymentError } from "@/lib/pay/provider";
import { sign, signed } from "@/lib/pay/signature";
import { SIMULATOR, pay, sessionObject, sessionOf, type SimEvent, simulated } from "@/lib/pay/simulator";
import { stripe } from "@/lib/pay/stripe";
import { factsOf, schedule } from "@/lib/owner";
import { stageOf } from "@/lib/next-action";
import { addDays } from "@/lib/time";
import { NOW, openTest, POSTGRES, sentQuote } from "./kit";

// The webhook route opens the app's own database, so these tests get a folder of their own.
const folder = mkdtempSync(join(tmpdir(), "counterfoil-pay-"));
process.env.DATA_DIR = folder;
delete process.env.DATABASE_URL_UNPOOLED;
if (POSTGRES) process.env.DATABASE_URL = POSTGRES; else delete process.env.DATABASE_URL;
// The app opens its databases by their real names. A run before this one may have left them behind.
beforeAll(async () => {
  if (!POSTGRES) return;
  const db = openPostgres(POSTGRES, "public", { tables: "", fileRules: "", postgresRules: "" });
  for (const name of ["counterfoil", "simulator"]) await db.run(`DROP SCHEMA IF EXISTS ${name} CASCADE`);
  await db.close();
});
delete process.env.STRIPE_SECRET_KEY;
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const WORKSPACE = "00000000-0000-4000-8000-000000000000";
const URLS = { success: "/paid", cancel: "/back" };
const post = (body: string, header: string | null) => POST(new Request("http://localhost/api/stripe/webhook", { method: "POST", body, headers: header ? { "stripe-signature": header } : {} }));
/** Exactly what the payment company does: a signed request to the real route. */
const deliver = async (event: SimEvent) => {
  const body = JSON.stringify(event), response = await post(body, sign(body, (await webhookSecrets())[0], new Date()));
  return { status: response.status, outcome: response.ok ? ((await response.json()) as { outcome: string }).outcome : null };
};
const count = async (db: Db, table: string, where = "1 = 1") => (await db.one<{ n: number }>(`SELECT count(*) AS n FROM ${table} WHERE ${where}`))!.n;

let sim: Db, sent: SimEvent[], company: ReturnType<typeof simulated>;
const hold = async (event: SimEvent) => void sent.push(event);

/** An accepted quote with an open payment page. Its deposit is 30 % of $9,189.50. */
async function due() {
  const db = shared();
  await db.run("INSERT INTO workspace (id, owner_hash, visitor, created_at, ends_at) VALUES (?, 'w', 'test', '', '9') ON CONFLICT DO NOTHING", WORKSPACE);
  const quote = await sentQuote({}, { db, workspaceId: WORKSPACE });
  await accept(db, { token: quote.token, versionId: quote.version.id, chosen: [], shownTotal: quote.price(), name: "Dana Whitfield", agreed: true }, NOW);
  const page = await startDeposit(db, quote.quoteId, company, URLS, new Date());
  if (!page.ok) throw new Error(page.message);
  const session = (await sessionOf(sim, page.url.split("/").at(-1)!))!;
  return { ...quote, session, stage: async () => stageOf(await factsOf(db, quote.quoteId), NOW) };
}
const payWith = async (id: string, card: "works" | "declined" | "empty", delivery: "normal" | "twice" | "late" = "normal") => {
  const from = sent.length, result = await pay(sim, id, card, delivery, new Date(), hold);
  return { result, events: sent.slice(from) };
};

beforeEach(() => {
  sim = openTest(SIMULATOR);
  sent = [];
  company = simulated(sim, hold);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("the four cases of the plan", () => {
  test("paid: only the webhook releases the job, not the payment page", async () => {
    const { db, quoteId, session, stage } = await due();
    const { result, events } = await payWith(session.id, "works");
    expect(result).toEqual({ ok: true, to: "/paid" });
    expect(await stage()).toBe("accepted");
    expect(await deliver(events[0])).toEqual({ status: 200, outcome: "paid" });
    expect(await stage()).toBe("paid");
    expect(await depositOf(db, quoteId)).toMatchObject({ amountCents: 275685, status: "paid", extra: 0 });
    expect(await count(db, "job", `quote_id = '${quoteId}' AND status = 'ready'`)).toBe(1);
  });
  test("failed: a refused card releases nothing, and another card still works on the same page", async () => {
    const { db, quoteId, session, stage } = await due();
    const refused = await payWith(session.id, "empty");
    expect(refused.result).toMatchObject({ ok: false });
    expect(await deliver(refused.events[0])).toEqual({ status: 200, outcome: "declined" });
    expect(await stage()).toBe("accepted");
    expect((await paymentsOf(db, quoteId))[0]).toMatchObject({ status: "open", failure: "The bank says there isn't enough money on this card." });
    expect(await count(db, "job", `quote_id = '${quoteId}'`)).toBe(0);
    const good = await payWith(session.id, "works");
    expect(await deliver(good.events[0])).toMatchObject({ outcome: "paid" });
    expect((await depositOf(db, quoteId))?.failure).toBeNull();
  });
  test("repeated: the same event ten times leaves one payment, one job, one receipt and one entry", async () => {
    const { db, quoteId, session } = await due();
    const { events } = await payWith(session.id, "works");
    const outcomes = [];
    for (let n = 0; n < 10; n++) outcomes.push(await deliver(events[0]));
    expect(outcomes).toEqual([{ status: 200, outcome: "paid" }, ...Array(9).fill({ status: 200, outcome: "repeated" })]);
    for (const [table, where] of [["payment", "status = 'paid'"], ["job", "1 = 1"], ["outbox", "kind = 'receipt'"], ["activity", "kind = 'paid'"]]) expect(await count(db, table, `quote_id = '${quoteId}' AND ${where}`), table).toBe(1);
  });
  test("repeated: two different events about one payment count once too", async () => {
    const { db, quoteId, session } = await due();
    const { events: [event] } = await payWith(session.id, "works");
    await deliver(event);
    expect(await deliver({ ...event, id: "evt_other_1" })).toMatchObject({ outcome: "already paid" });
    expect(await deliver({ ...event, id: "evt_other_2", type: "checkout.session.async_payment_succeeded" })).toMatchObject({ outcome: "already paid" });
    expect(await count(db, "activity", `quote_id = '${quoteId}' AND kind = 'paid'`)).toBe(1);
  });
  test("late: a failure and an expiry that arrive after the payment change nothing", async () => {
    const { db, quoteId, session, stage } = await due();
    const refused = await payWith(session.id, "declined"), good = await payWith(session.id, "works");
    await deliver(good.events[0]);
    expect(await deliver(refused.events[0])).toMatchObject({ outcome: "too late" });
    expect(await deliver({ ...good.events[0], id: "evt_expired", type: "checkout.session.expired", data: { object: sessionObject(session, false) } })).toMatchObject({ outcome: "too late" });
    expect(await stage()).toBe("paid");
    expect(await depositOf(db, quoteId)).toMatchObject({ status: "paid", failure: null });
  });
  test("late: a payment counts although its page has run out in the meantime", async () => {
    const { db, quoteId, session, stage } = await due();
    const { events: [event] } = await payWith(session.id, "works");
    expect(await deliver({ ...event, id: "evt_expired_first", type: "checkout.session.expired", data: { object: sessionObject(session, false) } })).toMatchObject({ outcome: "expired" });
    expect(await deliver(event)).toMatchObject({ outcome: "paid" });
    expect(await stage()).toBe("paid");
    expect(await depositOf(db, quoteId)).toBeDefined();
  });
  test("late: the signature is as old as the delivery, not as old as the event", async () => {
    const { session } = await due();
    const { events: [event] } = await payWith(session.id, "works");
    const body = JSON.stringify({ ...event, created: 1 }), secret = (await webhookSecrets())[0];
    expect((await post(body, sign(body, secret, new Date(Date.now() - 301_000)))).status).toBe(400);
    expect((await post(body, sign(body, secret, new Date()))).status).toBe(200);
  });
});

describe("events that must not be believed", () => {
  test("no signature, a wrong one, a changed body and an old scheme are refused", async () => {
    const { db, quoteId, session } = await due();
    const { events: [event] } = await payWith(session.id, "works");
    const body = JSON.stringify(event), secret = (await webhookSecrets())[0], good = sign(body, secret, new Date());
    for (const [text, header] of [[body, null], [body, ""], [body, "t=1,v1=00"], [body, sign(body, "whsec_guess", new Date())], [body, good.replace("v1=", "v0=")], [body.replace("275685", "1"), good], [body, good.replace(/t=\d+/, "t=0")]] as const)
      expect((await post(text, header)).status, String(header)).toBe(400);
    expect(await depositOf(db, quoteId)).toBeUndefined();
    expect((await post(body, good)).status).toBe(200);
  });
  test("extra entries and a second secret are fine", () => {
    const now = new Date(), header = `${sign("{}", "new", now)},v0=abc,secret=whsec_x,payload=1`;
    expect(signed("{}", header, ["old", "new"], now)).toBe(true);
    expect(signed("{}", `${sign("{}", "wrong", now)},v1=${sign("{}", "new", now).split("v1=")[1]}`, ["new"], now)).toBe(true);
    expect(signed("{}", sign("{}", "", now), [""], now)).toBe(false);
  });
  test("a signed event with another amount or currency doesn't release the job", async () => {
    const { db, quoteId, session, stage } = await due();
    const { events: [event] } = await payWith(session.id, "works");
    const change = (id: string, object: object) => ({ ...event, id, data: { object: { ...event.data.object, ...object } } });
    expect(await deliver(change("evt_less", { amount_total: 100 }))).toMatchObject({ outcome: "mismatch" });
    expect(await deliver(change("evt_yen", { currency: "jpy" }))).toMatchObject({ outcome: "mismatch" });
    expect(await stage()).toBe("accepted");
    expect((await factsOf(db, quoteId)).mismatch).toBe(2);
  });
  test("unknown payments, other events and live money are noted and change nothing", async () => {
    const { db, session, stage } = await due();
    const { events: [event] } = await payWith(session.id, "works");
    expect(await deliver({ ...event, id: "evt_unknown", data: { object: { ...event.data.object, client_reference_id: "somebody" } } })).toMatchObject({ status: 200, outcome: "unknown" });
    expect(await deliver({ ...event, id: "evt_session", data: { object: { ...event.data.object, id: "cs_test_other" } } })).toMatchObject({ outcome: "unknown" });
    expect(await deliver({ ...event, id: "evt_type", type: "customer.created" })).toMatchObject({ status: 200, outcome: "ignored" });
    expect(await deliver({ ...event, id: "evt_live", livemode: true } as never)).toMatchObject({ outcome: "wrong mode" });
    expect(await stage()).toBe("accepted");
    expect(await count(db, "payment_event", "id IN ('evt_unknown', 'evt_type', 'evt_live')")).toBe(3);
  });
  test("an event that fails halfway is forgotten, so the next try works", async () => {
    const { db, quoteId, session, stage } = await due();
    const { events: [event] } = await payWith(session.id, "works");
    await db.run("ALTER TABLE job RENAME TO lost");
    expect((await deliver(event)).status).toBe(500);
    expect(await depositOf(db, quoteId)).toBeUndefined();
    await db.run("ALTER TABLE lost RENAME TO job");
    expect(await deliver(event)).toMatchObject({ status: 200, outcome: "paid" });
    expect(await stage()).toBe("paid");
  });
});

describe("paying once", () => {
  test("two tabs get the same payment page", async () => {
    const { db, quoteId, session } = await due();
    const again = await startDeposit(db, quoteId, company, URLS, new Date());
    expect(again).toMatchObject({ ok: true, url: `/checkout/${session.id}` });
    expect(await paymentsOf(db, quoteId)).toHaveLength(1);
  });
  test("nothing to pay before the acceptance and after the payment", async () => {
    const { db, quoteId } = await sentQuote();
    expect(await startDeposit(db, quoteId, company, URLS, NOW)).toMatchObject({ ok: false });
    const other = await due();
    await deliver((await payWith(other.session.id, "works")).events[0]);
    expect(await startDeposit(other.db, other.quoteId, company, URLS, new Date())).toMatchObject({ ok: false, message: "The deposit is already paid." });
  });
  test("a page that ran out is followed by a new one, and paying both is noticed", async () => {
    const { db, quoteId, session, stage } = await due();
    const first = await payWith(session.id, "works");
    const page = await startDeposit(db, quoteId, company, URLS, new Date(Date.now() + 61 * 60_000));
    if (!page.ok) throw new Error(page.message);
    const second = await payWith(page.url.split("/").at(-1)!, "works");
    expect(await deliver(second.events[0])).toMatchObject({ outcome: "paid" });
    expect(await deliver(first.events[0])).toMatchObject({ outcome: "paid twice" });
    expect(await stage()).toBe("paid");
    expect((await factsOf(db, quoteId)).extraCents).toBe(275685);
    expect(await count(db, "job", `quote_id = '${quoteId}'`)).toBe(1);
  });
  test("slow payment methods wait for the money", async () => {
    const { session, stage, db, quoteId } = await due();
    const base = (await payWith(session.id, "works")).events[0];
    expect(await deliver({ ...base, id: "evt_unpaid", data: { object: sessionObject(session, false) } })).toMatchObject({ outcome: "waiting" });
    expect(await stage()).toBe("accepted");
    expect(await startDeposit(db, quoteId, company, URLS, new Date())).toMatchObject({ ok: false });
    expect(await deliver({ ...base, id: "evt_bank_no", type: "checkout.session.async_payment_failed", data: { object: sessionObject(session, false) } })).toMatchObject({ outcome: "failed" });
    expect((await startDeposit(db, quoteId, company, URLS, new Date())).ok).toBe(true);
  });
});

describe("refunds", () => {
  async function paid() {
    const quote = await due();
    await deliver((await payWith(quote.session.id, "works")).events[0]);
    sent = [];
    return { ...quote, payment: (await depositOf(quote.db, quote.quoteId))! };
  }
  test("the job is cancelled when the money is back, not when the button is pressed", async () => {
    const { db, quoteId, payment, stage } = await paid();
    expect(await askRefund(db, quoteId, payment.id, payment.amountCents, company, NOW)).toEqual({ ok: true });
    await vi.waitFor(() => expect(sent).toHaveLength(2), { timeout: 20_000 });
    expect(await stage()).toBe("paid");
    expect(await deliver(sent[0])).toMatchObject({ outcome: "refund pending" });
    expect(await deliver(sent[1])).toMatchObject({ outcome: "refunded" });
    expect(await deliver(sent[1])).toMatchObject({ outcome: "repeated" });
    expect(await deliver({ ...sent[0], id: "evt_pending_late" })).toMatchObject({ outcome: "too late" });
    expect(await stage()).toBe("refunded");
    expect(await factsOf(db, quoteId)).toMatchObject({ refundedCents: payment.amountCents, refundPending: 0 });
  });
  test("a part keeps the job, and never more than was paid goes back", async () => {
    const { db, quoteId, payment, stage } = await paid();
    expect((await askRefund(db, quoteId, payment.id, 100000, company, NOW)).ok).toBe(true);
    for (const cents of [payment.amountCents, 175686, 0, -1, 1.5, Number.NaN]) expect((await askRefund(db, quoteId, payment.id, cents, company, NOW)).ok, String(cents)).toBe(false);
    await vi.waitFor(() => expect(sent).toHaveLength(2), { timeout: 20_000 });
    await deliver(sent[1]);
    expect(await stage()).toBe("paid");
    expect((await askRefund(db, quoteId, payment.id, 175685, company, NOW)).ok).toBe(true);
    expect(await askRefund(db, quoteId, payment.id, 1, company, NOW)).toMatchObject({ ok: false });
  });
  test("an event that overtakes the answer finds the same refund, and one from the company's dashboard counts too", async () => {
    const { db, quoteId, payment } = await paid();
    const overtaking = simulated(sim, deliver);
    await askRefund(db, quoteId, payment.id, 5000, overtaking, NOW);
    await vi.waitFor(async () => expect((await factsOf(db, quoteId)).refundedCents).toBe(5000), { timeout: 20_000 });
    expect(await count(db, "refund", `payment_id = '${payment.id}'`)).toBe(1);
    await applyEvent(db, { id: "evt_dashboard", type: "refund.created", livemode: false, data: { object: { id: "re_dashboard", amount: 700, payment_intent: payment.chargeRef, status: "succeeded" } } }, NOW);
    expect((await factsOf(db, quoteId)).refundedCents).toBe(5700);
  });
  test("a refund the bank sends back is shown, and can be tried again", async () => {
    const { db, quoteId, payment } = await paid();
    await askRefund(db, quoteId, payment.id, 5000, company, NOW);
    await vi.waitFor(() => expect(sent).toHaveLength(2), { timeout: 20_000 });
    const failed = { ...sent[1], id: "evt_failed", type: "refund.failed", data: { object: { ...sent[1].data.object, status: "failed" } } };
    expect(await deliver(failed)).toMatchObject({ outcome: "refund failed" });
    expect(await deliver(sent[1])).toMatchObject({ outcome: "too late" });
    expect(await factsOf(db, quoteId)).toMatchObject({ refundedCents: 0, refundFailed: 1 });
    expect((await askRefund(db, quoteId, payment.id, payment.amountCents, company, NOW)).ok).toBe(true);
  });
  test("a clear no from the company ends the refund, silence keeps it open", async () => {
    const { db, quoteId, payment } = await paid();
    const failing = (error: Error) => ({ ...company, refund: async () => { throw error; } });
    expect(await askRefund(db, quoteId, payment.id, 5000, failing(new PaymentError("No balance")), NOW)).toMatchObject({ ok: false });
    expect(await factsOf(db, quoteId)).toMatchObject({ refundFailed: 1, refundPending: 0 });
    expect(await askRefund(db, quoteId, payment.id, 5000, failing(new Error("Timeout")), NOW)).toMatchObject({ ok: false });
    expect((await factsOf(db, quoteId)).refundPending).toBe(1);
  });
  test("another quote's payment can't be refunded", async () => {
    const one = await paid(), two = await paid();
    expect((await askRefund(one.db, one.quoteId, two.payment.id, 100, company, NOW)).ok).toBe(false);
  });
  test("a job needs a paid deposit", async () => {
    const { db, quoteId } = await due();
    expect(await schedule(db, quoteId, "2027-01-11", NOW)).toMatchObject({ ok: false });
    const done = await paid();
    expect(await schedule(done.db, done.quoteId, "2026-12-25", NOW)).toMatchObject({ ok: false });
    expect(await schedule(done.db, done.quoteId, "2027-01-11", NOW)).toEqual({ ok: true });
  });
});

describe("Stripe itself, against a stand-in server", () => {
  async function standIn(answer: (path: string, form: URLSearchParams) => [number, unknown], work: (origin: string, calls: { request: IncomingMessage; form: URLSearchParams }[]) => Promise<void>) {
    const calls: { request: IncomingMessage; form: URLSearchParams }[] = [];
    const server = createServer(async (request, response) => {
      let body = "";
      for await (const part of request) body += part;
      const form = new URLSearchParams(body);
      calls.push({ request, form });
      const [status, data] = answer(request.url!, form);
      response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(data));
    });
    await new Promise<void>((ready) => server.listen(0, ready));
    try { await work(`http://localhost:${(server.address() as AddressInfo).port}`, calls); } finally { server.close(); }
  }
  const order = { paymentId: "p1", cents: 275685, currency: "usd" as const, title: "Deposit", email: "dana@example.com", successUrl: "https://example.com/paid", cancelUrl: "https://example.com/back", endsAt: addDays(NOW, 1) };

  test("the request holds our amount, our number for the payment and a key against doubles", () => standIn(() => [200, { id: "cs_test_1", url: "https://checkout.stripe.com/c/1" }], async (origin, calls) => {
    expect(await stripe("sk_test_x", origin).startCheckout(order)).toEqual({ id: "cs_test_1", url: "https://checkout.stripe.com/c/1" });
    expect(calls[0].request.url).toBe("/v1/checkout/sessions");
    expect(calls[0].request.headers).toMatchObject({ authorization: "Bearer sk_test_x", "idempotency-key": "checkout-p1", "stripe-version": "2026-12-16.endive" });
    expect(Object.fromEntries(calls[0].form)).toMatchObject({ mode: "payment", "line_items[0][price_data][unit_amount]": "275685", client_reference_id: "p1", "payment_intent_data[metadata][payment_id]": "p1" });
  }));
  test("a refund names the payment and carries its own key", () => standIn(() => [200, { id: "re_1", status: "pending" }], async (origin, calls) => {
    await stripe("sk_test_x", origin).refund({ refundId: "r1", paymentId: "p1", chargeRef: "pi_1", cents: 500 });
    expect(calls[0].request.headers["idempotency-key"]).toBe("refund-r1");
    expect(Object.fromEntries(calls[0].form)).toMatchObject({ payment_intent: "pi_1", amount: "500", "metadata[refund_id]": "r1" });
  }));
  test("an error answer becomes a clear no", () => standIn(() => [402, { error: { message: "No such customer" } }], async (origin) => {
    await expect(stripe("sk_test_x", origin).startCheckout(order)).rejects.toThrow(new PaymentError("No such customer"));
  }));
  test("live keys are refused", () => {
    for (const key of ["sk_live_x", "rk_live_x", "pk_test_x", "x"]) expect(() => stripe(key)).toThrow("test key");
  });
  test("with Stripe switched on, the simulator's signature opens nothing", async () => {
    const { session, stage } = await due();
    const { events: [event] } = await payWith(session.id, "works");
    const body = JSON.stringify(event), header = sign(body, (await webhookSecrets())[0], new Date());
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
    await expect(webhookSecrets()).rejects.toThrow("STRIPE_WEBHOOK_SECRET");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_real");
    expect(provider().name).toBe("stripe");
    expect((await post(body, header)).status).toBe(400);
    expect((await post(body, sign(body, "whsec_real", new Date()))).status).toBe(200);
    vi.unstubAllEnvs();
    expect(await stage()).toBe("paid");
  });
});

test("the simulator stores no card, and its page can be paid once", async () => {
  const { session } = await due();
  await payWith(session.id, "works");
  const again = await payWith(session.id, "works");
  expect(again.events).toHaveLength(0);
  const kept = JSON.stringify([await sim.all("SELECT * FROM session"), await shared().all("SELECT * FROM payment")]);
  expect(/42424242|40000000/.test(kept)).toBe(false);
});
