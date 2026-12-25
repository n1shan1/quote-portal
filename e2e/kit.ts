import { DatabaseSync } from "node:sqlite";
import { expect, type Locator, type Page } from "@playwright/test";
import { DATA } from "../playwright.config";

/** Asks the server's database. Only for looking, and for moving a date that nobody can wait for. */
export function look<T>(sql: string, ...values: (string | number)[]): T[] {
  const db = new DatabaseSync(`${DATA}/counterfoil.db`);
  try { return db.prepare(sql).all(...values) as T[]; } finally { db.close(); }
}
export function set(sql: string, ...values: (string | number)[]) {
  const db = new DatabaseSync(`${DATA}/counterfoil.db`);
  try { db.exec("PRAGMA busy_timeout = 5000"); return db.prepare(sql).run(...values).changes; } finally { db.close(); }
}

/** Starts a demo as the buttons of the first page do, and opens where they lead. */
export async function start(page: Page, as: "customer" | "owner" | "both") {
  const answer = await page.request.post("/demo", { form: { as, again: "1" }, maxRedirects: 0 });
  expect(answer.status()).toBe(303);
  const to = answer.headers().location;
  await page.goto(to);
  return to;
}
/** A customer's quote page, with its link and the quote's id. */
export async function customer(page: Page) {
  const path = await start(page, "customer");
  const id = (await page.getByRole("link", { name: "See the owner’s side" }).getAttribute("href"))!.split("/").at(-1)!;
  return { path, id };
}

export const amount = (page: Page) => page.locator(".sheet-sum");
export const option = (page: Page, name: string) => page.locator(".options label", { hasText: name });
/** Next.js saves options shortly after a tap. The next step waits for that. */
export async function tap(page: Page, name: string) {
  const saved = page.waitForResponse((answer) => answer.request().method() === "POST" && answer.url().includes("/q/"));
  await option(page, name).click();
  await saved;
}
export async function sign(page: Page, name = "Dana Whitfield") {
  await page.getByLabel("Your full name").fill(name);
  await page.locator(".agree").click();
}
export async function accept(page: Page) {
  await sign(page);
  await page.getByRole("button", { name: /^Accept for/ }).click();
  await expect(page.getByRole("heading", { name: "Accepted. One step left" })).toBeVisible();
}
export async function toCheckout(page: Page) {
  await page.getByRole("button", { name: /^Pay the .* deposit$/ }).click();
  await page.waitForURL(/\/checkout\//);
}
export async function pay(page: Page, { card, arrives }: { card?: string; arrives?: "late" | "Twice" } = {}) {
  await toCheckout(page);
  if (card) await page.getByText(card, { exact: true }).click();
  if (arrives) {
    await page.getByText("How should the confirmation arrive?").click();
    await page.getByText(arrives === "late" ? "Eight seconds late" : arrives, { exact: true }).click();
  }
  await page.getByRole("button", { name: /^Pay \$/ }).click();
}
/** Collects everything the browser complains about. */
export function complaints(page: Page) {
  const list: string[] = [];
  page.on("console", (message) => { if (["error", "warning"].includes(message.type())) list.push(message.text()); });
  page.on("pageerror", (error) => list.push(error.message));
  return list;
}
export const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
export const place = async (part: Locator) => (await part.boundingBox())!;
