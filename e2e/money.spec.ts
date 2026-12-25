import { createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";
import { accept, customer, look, pay } from "./kit";

const HOOK = "/api/stripe/webhook";
const paidEvents = (id: string) => look("SELECT 1 FROM activity WHERE quote_id = ? AND kind = 'paid'", id);

test("a confirmation that arrives twice counts once", async ({ page }) => {
  const { id } = await customer(page);
  await accept(page);
  await pay(page, { arrives: "Twice" });
  await expect(page.getByRole("heading", { name: "Deposit paid" })).toBeVisible();
  await page.goto(`/owner/quotes/${id}`);
  await expect(page.locator(".timeline").getByText("The deposit is paid", { exact: true })).toHaveCount(1);
  expect(paidEvents(id)).toHaveLength(1);
  expect(look("SELECT 1 FROM payment WHERE quote_id = ?", id)).toHaveLength(1);
});

test("a card without enough money is told apart from a refusal", async ({ page }) => {
  await customer(page);
  await accept(page);
  await pay(page, { card: "4000 0000 0000 9995" });
  await expect(page.locator(".checkout [role=alert]")).toContainText(/money/);
});

test("only the test cards work, and the number never leaves the browser", async ({ page }) => {
  await customer(page);
  await accept(page);
  await page.getByRole("button", { name: /^Pay the/ }).click();
  await page.waitForURL(/checkout/);
  const sent: string[] = [];
  page.on("request", (request) => sent.push(request.postData() ?? ""));
  await page.getByLabel("Card number").fill("5555 5555 5555 4444");
  await page.getByRole("button", { name: /^Pay \$/ }).click();
  await expect(page.getByText("Never type a real card number into this page.")).toBeVisible();
  await page.getByLabel("Card number").fill("4242424242424242");
  await page.getByRole("button", { name: /^Pay \$/ }).click();
  await expect(page.getByRole("heading", { name: "Deposit paid" })).toBeVisible();
  expect(sent.join()).not.toMatch(/4242|5555/);
});

test("coming back from the payment page proves nothing", async ({ page }) => {
  const { path, id } = await customer(page);
  await accept(page);
  await page.goto("/paid");
  await expect(page).toHaveURL(new RegExp(`${path}\\?from=paid`));
  await expect(page.getByRole("heading", { name: "Deposit paid" })).toHaveCount(0);
  expect(paidEvents(id)).toHaveLength(0);
});

test("the webhook takes only what is signed", async ({ page }) => {
  const { id } = await customer(page);
  await accept(page);
  await page.getByRole("button", { name: /^Pay the/ }).click();
  await page.waitForURL(/checkout/);
  const session = page.url().split("/").at(-1)!, seconds = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({ id: "evt_made_up", type: "checkout.session.completed", created: seconds, livemode: false, data: { object: { id: session, object: "checkout.session", payment_status: "paid", amount_total: 445800, currency: "usd", payment_intent: "pi_made_up" } } });
  const sign = (secret: string, at = seconds) => `t=${at},v1=${createHmac("sha256", secret).update(`${at}.${body}`).digest("hex")}`;
  const send = (signature?: string) => page.request.post(HOOK, { data: body, headers: { "content-type": "application/json", ...(signature ? { "stripe-signature": signature } : {}) } });
  expect((await send()).status()).toBe(400);
  expect((await send(sign("whsec_guess"))).status()).toBe(400);
  expect((await send("t=1,v1=")).status()).toBe(400);
  expect((await page.request.get(HOOK)).status()).toBe(405);
  expect(paidEvents(id)).toHaveLength(0);
  expect(look("SELECT 1 FROM payment WHERE quote_id = ? AND status = 'paid'", id)).toHaveLength(0);
});

test("a second tab can't pay the same deposit again", async ({ page, context }) => {
  const { path, id } = await customer(page);
  await accept(page);
  const second = await context.newPage();
  await second.goto(path);
  await second.getByRole("button", { name: /^Pay the/ }).click();
  await second.waitForURL(/checkout/);
  await pay(page);
  await expect(page.getByRole("heading", { name: "Deposit paid" })).toBeVisible();
  const again = second.getByRole("button", { name: /^Pay \$/ });
  if (await again.isVisible()) await again.click();
  await expect.poll(() => paidEvents(id).length).toBe(1);
  expect(look("SELECT 1 FROM payment WHERE quote_id = ? AND status = 'paid'", id)).toHaveLength(1);
});
