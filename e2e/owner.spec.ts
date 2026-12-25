import { expect, test } from "@playwright/test";
import { accept, amount, complaints, customer, look, pay, start, tap } from "./kit";

test("the list puts first what can't wait, and says why", async ({ page }) => {
  const problems = complaints(page);
  await start(page, "owner");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("3 customers are waiting for you");
  const first = page.locator(".todo").first().getByRole("listitem");
  await expect(first).toHaveCount(3);
  await expect(first.filter({ hasText: "Carl Dupree" })).toContainText("Schedule the job");
  await expect(first.filter({ hasText: "Andre Mitchell" })).toContainText("Answer the question");
  await expect(page.getByRole("link", { name: /Paula Reyes/ })).toContainText("Help with the deposit");
  expect(problems).toEqual([]);
});

test("each action moves the quote to its next one", async ({ page }) => {
  await start(page, "owner");
  await page.getByRole("link", { name: /Carl Dupree/ }).click();
  const day = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel("Start day").fill(day);
  await page.getByRole("button", { name: "Schedule" }).click();
  await expect(page.getByRole("heading", { name: "Nothing to do" })).toBeVisible();
  await expect(page.locator(".timeline li").first()).toContainText("You scheduled the job");

  await page.goto("/owner");
  await page.getByRole("link", { name: /Tessa Lindqvist/ }).click();
  await page.getByRole("button", { name: "Send a reminder" }).click();
  await expect(page.locator(".timeline li").first()).toContainText("You sent a reminder");
  await expect(page.locator(".outbox li").first()).toContainText("Tessa");
  await expect(page.getByRole("button", { name: "Send a reminder" })).toHaveCount(0);
});

test("a new quote: written, sent, opened by its customer", async ({ page, context }) => {
  await start(page, "owner");
  await page.getByRole("link", { name: "New quote" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Greta Holm");
  await page.getByLabel("Email").fill("greta.holm@example.com");
  await page.getByLabel("What is it?").fill("Two roof windows");
  await page.getByLabel("In a sentence or two").fill("We put two roof windows into the attic.");
  await page.getByLabel("Line 1", { exact: true }).fill("Roof windows");
  await page.getByLabel("Quantity").fill("2");
  await page.getByLabel("Price for one, in $").fill("1,250.50");
  await page.getByRole("button", { name: "Add an option" }).click();
  await page.getByLabel("Line 2", { exact: true }).fill("Blinds");
  await page.getByLabel("Price for one, in $").nth(1).fill("180");
  await expect(page.locator(".draft-end")).toContainText("$2,501 before options");
  await page.getByRole("button", { name: "Send version 1" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Greta Holm");
  await page.getByRole("button", { name: "Make a private link" }).click();
  const link = await page.getByLabel("Private link").inputValue();
  expect(link).toMatch(/^http:\/\/localhost:3140\/q\/[\w-]{43}$/);
  const phone = await context.newPage();
  await phone.goto(link);
  await tap(phone, "Blinds");
  await expect(amount(phone)).toContainText("$2,681");
  // The owner's page was open the whole time and tells it by itself.
  await expect(page.locator(".timeline").getByText("Greta chose options")).toBeVisible();
});

test("mistakes in a quote are named by their line", async ({ page }) => {
  await start(page, "owner");
  await page.goto("/owner/new");
  await page.getByLabel("Name", { exact: true }).fill("Greta Holm");
  await page.getByLabel("Email").fill("greta.holm@example.com");
  await page.getByLabel("What is it?").fill("Two roof windows");
  await page.getByLabel("In a sentence or two").fill("Two windows.");
  await page.getByLabel("Line 1", { exact: true }).fill("Roof windows");
  await page.getByLabel("Price for one, in $").fill("a lot");
  await page.getByRole("button", { name: "Send version 1" }).click();
  await expect(page.locator(".draft [role=alert]")).toHaveText("Line 1: write the price as a number, such as 95 or 9.25.");
  await expect(page.getByLabel("Line 1", { exact: true })).toHaveValue("Roof windows");
});

test("a refund: asked for, confirmed, shown to both sides", async ({ page }) => {
  const { path, id } = await customer(page);
  await accept(page);
  await pay(page);
  await expect(page.getByRole("heading", { name: "Deposit paid" })).toBeVisible();
  await page.goto(`/owner/quotes/${id}`);
  await page.getByText("Send money back").click();
  await page.getByLabel("Amount in dollars").fill("9999");
  await page.getByRole("button", { name: "Refund" }).click();
  await expect(page.locator(".refund .problem")).not.toBeEmpty();
  await page.getByLabel("Amount in dollars").fill("100.50");
  await page.getByRole("button", { name: "Refund" }).click();
  await expect(page.locator(".timeline").getByText("The refund is on the card")).toBeVisible();
  await expect(page.getByText("$100.50 sent back.")).toBeVisible();
  expect(look("SELECT refund.id FROM refund JOIN payment ON payment.id = refund.payment_id WHERE payment.quote_id = ?", id)).toHaveLength(1);
  await page.goto(path);
  await expect(page.getByText("$100.50 of it was sent back to your card.")).toBeVisible();
});

test("both sides next to each other", async ({ page }, { project }) => {
  test.skip(project.name === "phone", "offered on wide screens only");
  // The demo bar must not even be in what the server sends: it would flash.
  const framed: Promise<boolean>[] = [];
  page.on("response", (answer) => { if (answer.request().resourceType() === "document" && answer.frame() !== page.mainFrame()) framed.push(answer.text().then((text) => text.includes('class="demo-bar"'), () => false)); });
  await start(page, "both");
  const phone = page.frameLocator(".try-phone iframe"), office = page.frameLocator(".try-office iframe");
  await expect(phone.getByRole("heading", { name: "New roof on the house" })).toBeVisible();
  await expect(phone.locator(".demo-bar")).toHaveCount(0);
  await expect(office.getByText("Dana opened the quote", { exact: true })).toBeVisible();
  expect(framed.length).toBeGreaterThanOrEqual(2);
  expect(await Promise.all(framed)).not.toContain(true);
  await phone.getByText("Gutter guards").click();
  await expect(office.getByText("Gutter guards, now $16,155")).toBeVisible();
  await page.getByRole("button", { name: "Start again" }).click();
  await expect(phone.locator(".sheet-sum")).toContainText("$14,860");
});
