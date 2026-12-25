import { expect, test } from "@playwright/test";
import { accept, amount, customer, look, set, sign, start, tap, toCheckout } from "./kit";

test.describe("changed values in the browser can't change the price", () => {
  test("a changed total is refused", async ({ page }) => {
    const { id } = await customer(page);
    await page.locator("input[name=shown]").evaluate((field: HTMLInputElement) => { field.value = "100"; });
    await sign(page);
    // React writes the real total back when it draws the form again, so the changed one is put in at the last moment.
    await page.locator("#accept-form").evaluate((form: HTMLFormElement) => form.addEventListener("formdata", (event) => event.formData.set("shown", "100")));
    await page.getByRole("button", { name: /^Accept for/ }).click();
    await expect(page.locator(".accept [role=alert]")).not.toBeEmpty();
    expect(look("SELECT 1 FROM acceptance WHERE quote_id = ?", id)).toHaveLength(0);
    await page.reload();
    await expect(amount(page)).toContainText("$14,860");
  });

  test("an option of another quote, or a required line, can't be sent along", async ({ page }) => {
    const { id } = await customer(page);
    const [foreign] = look<{ id: string }>("SELECT line.id FROM line JOIN version ON version.id = line.version_id WHERE version.quote_id <> ? AND line.optional = 1 LIMIT 1", id);
    await page.locator(".options input").first().evaluate((box: HTMLInputElement, value) => { box.value = value; box.checked = true; }, foreign.id);
    await sign(page);
    await page.getByRole("button", { name: /^Accept for/ }).click();
    await expect(page.locator(".accept [role=alert]")).not.toBeEmpty();
    expect(look("SELECT 1 FROM acceptance WHERE quote_id = ?", id)).toHaveLength(0);
  });

  test("an unticked option is not billed, a ticked one is, whatever the page shows", async ({ page }) => {
    const { id } = await customer(page);
    await tap(page, "Gutter guards");
    await page.locator(".option-price").evaluateAll((all) => all.forEach((one) => { one.textContent = "+ $1"; }));
    await sign(page);
    await page.getByRole("button", { name: /^Accept for/ }).click();
    await expect(page.getByRole("heading", { name: "Accepted. One step left" })).toBeVisible();
    expect(look("SELECT total_cents, deposit_cents FROM acceptance WHERE quote_id = ?", id)).toEqual([expect.objectContaining({ total_cents: 1615500, deposit_cents: 484650 })]);
    // The payment page belongs to the payment company. It got its amount from the server.
    await toCheckout(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("$4,846.50");
  });
});

test.describe("links", () => {
  test("a guessed, a cut and a mistyped link show nothing about any quote", async ({ page }) => {
    const { path } = await customer(page);
    for (const wrong of [`/q/${"A".repeat(43)}`, path.slice(0, -1), `${path.slice(0, -1)}${path.endsWith("A") ? "B" : "A"}`, "/q/1047"]) {
      const answer = await page.goto(wrong);
      expect(answer?.status(), wrong).toBe(404);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("This link doesn’t lead to a quote");
      await expect(page.getByText(/Whitfield|14,860|1047/)).toHaveCount(0);
      expect((await page.request.get(`${wrong}/quote.pdf`)).status()).toBe(404);
      expect((await page.request.get(`${wrong}/pulse`)).status()).toBe(404);
    }
  });

  test("only the hash of a link is stored", async ({ page }) => {
    const { path, id } = await customer(page), token = path.split("/").at(-1)!;
    const rows = look<Record<string, unknown>>("SELECT * FROM link WHERE quote_id = ?", id);
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  test("an expired link opens nothing, and accepts nothing from a page that was already open", async ({ page, context }) => {
    const { path, id } = await customer(page);
    await sign(page);
    expect(set("UPDATE link SET ends_at = '2020-01-01T00:00:00.000Z' WHERE quote_id = ?", id)).toBeGreaterThan(0);
    await page.getByRole("button", { name: /^Accept for/ }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("This link has ended");
    expect(look("SELECT 1 FROM acceptance WHERE quote_id = ?", id)).toHaveLength(0);
    const other = await context.newPage();
    await other.goto(path);
    await expect(other.getByRole("heading", { level: 1 })).toHaveText("This link has ended");
    await expect(other.getByText(/Whitfield|14,860/)).toHaveCount(0);
  });

  test("the owner can turn all links off, and make a new one", async ({ page, context }) => {
    const { path, id } = await customer(page), office = await context.newPage();
    await office.goto(`/owner/quotes/${id}`);
    await office.getByRole("button", { name: "Turn all links off" }).click();
    await expect(office.getByText("0 links work now.")).toBeVisible();
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("This link has ended");
    await office.getByRole("button", { name: "Make a private link" }).click();
    await page.goto(await office.getByLabel("Private link").inputValue());
    await expect(amount(page)).toContainText("$14,860");
  });
});

test.describe("versions", () => {
  test("a replaced version can't be accepted from a page that was already open", async ({ page, context }) => {
    const { id } = await customer(page), office = await context.newPage();
    // The page of the customer hears nothing of the new version, as on a train.
    await page.route("**/pulse", (route) => route.abort());
    await sign(page);
    await office.goto(`/owner/quotes/${id}/edit`);
    await office.getByLabel("Price for one, in $").first().fill("105");
    await office.getByRole("button", { name: "Send version 3" }).click();
    await office.waitForURL(`**/owner/quotes/${id}`);
    await page.getByRole("button", { name: "Accept for $14,860" }).click();
    await expect(amount(page)).toContainText("$15,120");
    expect(look("SELECT 1 FROM acceptance WHERE quote_id = ?", id)).toHaveLength(0);
    await accept(page);
    expect(look("SELECT total_cents FROM acceptance WHERE quote_id = ?", id)).toEqual([expect.objectContaining({ total_cents: 1512000 })]);
  });

  test("a customer who is reading gets told about a new version, and nothing changes under their eyes", async ({ page, context }) => {
    const { id } = await customer(page), office = await context.newPage();
    await office.goto(`/owner/quotes/${id}/edit`);
    await office.getByLabel("Price for one, in $").first().fill("105");
    await office.getByRole("button", { name: "Send version 3" }).click();
    await expect(page.getByText("There is a newer version of this quote.")).toBeVisible();
    await expect(amount(page)).toContainText("$14,860");
    await page.getByRole("button", { name: "Show it" }).click();
    await expect(amount(page)).toContainText("$15,120");
  });

  test("a quote after its last day has no form, and its owner is told to renew it", async ({ page }) => {
    await start(page, "owner");
    await page.getByRole("link", { name: /Ravi Menon/ }).click();
    await expect(page.getByRole("heading", { name: "Send a fresh version" })).toBeVisible();
    await page.getByRole("button", { name: "Make a private link" }).click();
    await page.goto(await page.getByLabel("Private link").inputValue());
    await expect(page.getByRole("heading", { name: "This quote has ended" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Accept/ })).toHaveCount(0);
  });

  test("an accepted quote can't be changed any more", async ({ page }) => {
    const { id } = await customer(page);
    await accept(page);
    await page.goto(`/owner/quotes/${id}/edit`);
    await expect(page).toHaveURL(new RegExp(`/owner/quotes/${id}$`));
    await expect(page.getByText("Version 2 is locked.")).toBeVisible();
    expect(() => set("UPDATE line SET unit_cents = 1 WHERE version_id IN (SELECT version_id FROM acceptance WHERE quote_id = ?)", id)).toThrow(/locked/);
    expect(() => set("UPDATE acceptance SET total_cents = 1 WHERE quote_id = ?", id)).toThrow(/locked/);
  });
});

test.describe("the owner's pages", () => {
  test("nobody sees another workspace's quote", async ({ page, browser }) => {
    const { id } = await customer(page);
    const stranger = await browser.newContext(), other = await stranger.newPage();
    await other.goto(`/owner/quotes/${id}`);
    await expect(other).toHaveURL(/ended=1/);
    expect((await other.request.get("/owner/pulse")).status()).toBe(401);
    await start(other, "owner");
    expect((await other.goto(`/owner/quotes/${id}`))?.status()).toBe(404);
    await expect(other.getByText("Whitfield")).toHaveCount(0);
    expect((await other.request.get(`/owner/quotes/${id}/quote.pdf`)).status()).toBe(404);
    expect((await other.goto(`/owner/quotes/${id}/edit`))?.status()).toBe(404);
    await stranger.close();
  });

  test("private pages stay out of search engines and don't tell other sites their address", async ({ page }) => {
    const { path, id } = await customer(page);
    for (const address of [path, "/owner", `/owner/quotes/${id}`]) {
      const { "x-robots-tag": robots, "referrer-policy": referrer, "cache-control": cache } = (await page.request.get(address)).headers();
      expect({ robots, referrer }).toEqual({ robots: "noindex, nofollow", referrer: "same-origin" });
      expect(cache).toContain("no-store");
    }
  });
});

/** With action.bind() in a component, each of these once kept the server busy forever. A timeout here means it's back. */
test.describe("a refused form gets an answer without JavaScript too", () => {
  test.use({ javaScriptEnabled: false });
  test("on the customer's side", async ({ page }) => {
    const { id } = await customer(page);
    await sign(page, "D");
    await page.getByRole("button", { name: /^Accept for/ }).click();
    await expect(page.locator(".accept [role=alert]")).toContainText(/name/i);
    await page.getByLabel("Your message").fill("  ?  ");
    await page.locator(".ask button").click();
    await expect(page.locator(".ask [role=status]")).not.toBeEmpty();
    await sign(page);
    await page.getByRole("button", { name: /^Accept for/ }).click();
    await expect(page.getByRole("heading", { name: "Accepted. One step left" })).toBeVisible();
    await page.getByRole("button", { name: /^Pay the/ }).click();
    await page.getByText("The bank says no").click();
    await page.getByRole("button", { name: /^Pay \$/ }).click();
    await expect(page.locator(".checkout [role=alert]")).not.toBeEmpty();
    expect(look("SELECT 1 FROM acceptance WHERE quote_id = ?", id)).toHaveLength(1);
  });
  test("on the owner's side", async ({ page }) => {
    await start(page, "owner");
    await page.getByRole("link", { name: /Carl Dupree/ }).click();
    await page.getByText("Send money back").click();
    await page.getByLabel("Amount in dollars").fill("99999");
    await page.getByRole("button", { name: "Refund" }).click();
    await expect(page.locator(".refund .problem")).not.toBeEmpty();
    await page.getByRole("button", { name: "Make a private link" }).click();
    await expect(page.getByLabel("Private link")).toHaveValue(/\/q\//);
    await page.goto("/owner/new");
    await page.getByLabel("Name", { exact: true }).fill("Greta Holm");
    await page.getByLabel("Email").fill("greta.holm@example.com");
    await page.getByLabel("What is it?").fill("Two roof windows");
    await page.getByLabel("In a sentence or two").fill("Two windows.");
    await page.getByLabel("Line 1", { exact: true }).fill("Roof windows");
    await page.getByLabel("Price for one, in $").fill("90");
    await page.getByRole("button", { name: "Send version 1" }).click();
    await expect(page.locator(".draft [role=alert]")).not.toBeEmpty();
  });
});
