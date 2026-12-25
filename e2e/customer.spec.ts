import { expect, test } from "@playwright/test";
import { accept, amount, complaints, customer, look, pay, sign, tap } from "./kit";

test("from the link to the paid deposit", async ({ page }) => {
  const problems = complaints(page), { path, id } = await customer(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("New roof on the house");
  await expect(amount(page)).toContainText("$14,860");
  await tap(page, "Thicker shingles");
  await tap(page, "Gutter guards");
  await expect(amount(page)).toContainText("$18,443");
  await sign(page);
  await page.getByRole("button", { name: "Accept for $18,443" }).click();
  await expect(page.getByRole("heading", { name: "Accepted. One step left" })).toBeInViewport();
  await expect(page.getByText("This half is yours. The cuts match.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pay the $5,532.90 deposit" })).toBeInViewport();
  await pay(page);
  await expect(page.getByRole("heading", { name: "Deposit paid" })).toBeInViewport();
  expect(new URL(page.url()).pathname).toBe(path);

  const saved = look<{ name: string; total_cents: number; consent: string; accepted_at: string }>("SELECT * FROM acceptance WHERE quote_id = ?", id);
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({ name: "Dana Whitfield", total_cents: 1844300 });
  expect(saved[0].consent).toContain("$18,443");

  await page.goto(`/owner/quotes/${id}`);
  await expect(page.getByRole("heading", { name: "Schedule the job" })).toBeVisible();
  const story = page.locator(".timeline");
  for (const line of [/Dana opened the quote.*Version 2/, /Dana accepted version 2/, /The deposit is paid/]) await expect(story.getByRole("listitem").filter({ hasText: line })).toHaveCount(1);
  expect(problems).toEqual([]);
});

test("a question goes to the owner, and the answer comes back by itself", async ({ page, context }) => {
  const { id } = await customer(page);
  await page.getByLabel("Your message").fill("Can you start before March?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Sent. The answer will appear here.")).toBeVisible();
  const office = await context.newPage();
  await office.goto(`/owner/quotes/${id}`);
  await expect(office.getByRole("heading", { name: "Answer the question" })).toBeVisible();
  await office.getByLabel("Your answer").fill("Yes, in the last week of February.");
  await office.getByRole("button", { name: "Send the answer" }).click();
  await expect(office.locator(".timeline li", { hasText: "Yes, in the last week of February." }).getByText("You answered")).toBeVisible();
  await expect(page.locator(".thread").getByText("Yes, in the last week of February.")).toBeVisible();
});

test("the form says what is missing", async ({ page }) => {
  await customer(page);
  await sign(page, " D ");
  await page.getByRole("button", { name: /^Accept for/ }).click();
  await expect(page.locator(".accept [role=alert]")).toContainText(/name/i);
  await expect(page.getByLabel("Your full name")).toHaveAttribute("aria-invalid", "true");
});

test("a declined card can be followed by one that works", async ({ page }) => {
  const { id } = await customer(page);
  await accept(page);
  await pay(page, { card: "4000 0000 0000 0002" });
  await expect(page.locator(".checkout [role=alert]")).not.toBeEmpty();
  await page.getByRole("link", { name: "Go back without paying" }).click();
  await expect(page.getByRole("heading", { name: "The deposit didn’t go through" })).toBeVisible();
  await expect(page.getByText("Nothing was charged. You can try another card.")).toBeVisible();
  await pay(page);
  await expect(page.getByRole("heading", { name: "Deposit paid" })).toBeVisible();
  expect(look("SELECT id FROM payment WHERE quote_id = ? AND status = 'paid'", id)).toHaveLength(1);
});

test("a late confirmation: the page says so, and changes by itself", async ({ page }) => {
  await customer(page);
  await accept(page);
  await pay(page, { arrives: "late" });
  await expect(page.getByRole("heading", { name: "Waiting for the bank" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Deposit paid" })).toBeVisible({ timeout: 12_000 });
});

test("the quote, the signed copy and the receipt are files", async ({ page }) => {
  const { path } = await customer(page);
  const get = async (name: string) => { const file = await page.request.get(`${path}/${name}`); return { status: file.status(), type: file.headers()["content-type"], start: (await file.body()).subarray(0, 5).toString() }; };
  expect(await get("quote.pdf")).toEqual({ status: 200, type: "application/pdf", start: "%PDF-" });
  expect((await get("receipt.pdf")).status).toBe(404);
  await accept(page);
  await pay(page);
  await expect(page.getByRole("link", { name: "Your receipt (PDF)" })).toBeVisible();
  expect(await get("receipt.pdf")).toEqual({ status: 200, type: "application/pdf", start: "%PDF-" });
});

test("on a phone the price stays in reach until the form is there", async ({ page }, { project }) => {
  test.skip(project.name !== "phone", "only phones have the bar");
  await customer(page);
  const bar = page.locator(".bar");
  await expect(bar).toBeInViewport();
  await tap(page, "Gutter guards");
  await expect(bar).toContainText("$16,155");
  await bar.getByRole("link", { name: "Accept" }).click();
  await expect(page.getByRole("heading", { name: "Accept the quote" })).toBeInViewport();
  await expect(bar).not.toBeInViewport();
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("options, acceptance and payment still work", async ({ page }) => {
    await customer(page);
    await page.locator(".options label", { hasText: "Gutter guards" }).click();
    await sign(page);
    await page.getByRole("button", { name: /^Accept for/ }).click();
    // The total on the page was the old one. The server answers with the new one instead of guessing what was meant.
    await expect(amount(page)).toContainText("$16,155");
    await sign(page);
    await page.getByRole("button", { name: "Accept for $16,155" }).click();
    await page.getByRole("button", { name: "Pay the $4,846.50 deposit" }).click();
    await page.getByRole("button", { name: /^Pay \$/ }).click();
    await page.goto(new URL(page.url()).pathname);
    await expect(page.getByRole("heading", { name: /Deposit paid|Waiting for the bank/ })).toBeVisible();
  });
});
