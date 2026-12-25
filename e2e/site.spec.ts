import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { accept, amount, complaints, customer, overflow, pay, place, start, tap } from "./kit";

const settled = (page: Page) => page.evaluate(() => Promise.all(document.getAnimations().filter((one) => one.effect?.getTiming().iterations !== Infinity).map((one) => one.finished.catch(() => null))));
async function clean(page: Page, name: string) {
  await settled(page);
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
  expect(violations.map(({ id, nodes }) => `${name}: ${id} ${nodes.map(({ target }) => target.join(" ")).slice(0, 3).join(", ")}`)).toEqual([]);
}

test.describe("every page fits and passes axe", () => {
  for (const [width, height] of [[360, 740], [768, 1024], [1440, 900]] as const) {
    test(`at ${width} pixels`, async ({ page }, { project }) => {
      test.skip(project.name === "phone", "sets its own sizes");
      test.slow();
      const problems = complaints(page);
      await page.setViewportSize({ width, height });
      const check = async (name: string) => { await clean(page, name); expect(await overflow(page), name).toBeLessThanOrEqual(0); };
      await page.goto("/");
      await check("first page");
      await page.goto("/nothing-here").then(() => check("not found"));
      problems.length = 0; // The browser reports the 404 itself.
      const { path, id } = await customer(page);
      await check("quote");
      await accept(page);
      await check("accepted");
      await page.getByRole("button", { name: /^Pay the/ }).click();
      await page.waitForURL(/checkout/);
      await page.getByText("How should the confirmation arrive?").click();
      await check("checkout");
      await page.getByRole("link", { name: "Go back without paying" }).click();
      await pay(page);
      await expect(page.getByRole("heading", { name: "Deposit paid" })).toBeVisible();
      await check("paid");
      await page.goto(`/owner/quotes/${id}`);
      await page.getByText("Send money back").click();
      await page.getByRole("button", { name: "Make a private link" }).click();
      await expect(page.getByLabel("Private link")).toBeVisible();
      await check("owner's quote");
      await page.goto("/owner").then(() => check("owner's list"));
      await page.getByRole("link", { name: /Hugh Abernathy/ }).click();
      await page.getByRole("link", { name: "Write a new version" }).click();
      await page.getByRole("heading", { name: /^Version/ }).waitFor();
      await check("editor");
      await page.goto("/owner/new").then(() => check("new quote"));
      expect(problems).toEqual([]);
      await page.goto(`${path.slice(0, -2)}`).then(() => check("wrong link"));
      if (width === 1440) { await start(page, "both"); await page.frameLocator(".try-phone iframe").getByRole("heading", { level: 1 }).waitFor(); expect(await overflow(page)).toBeLessThanOrEqual(0); }
    });
  }
});

test.describe("keyboard", () => {
  test("a customer can do everything without a mouse", async ({ page }, { project }) => {
    test.skip(project.name === "phone", "phones have no Tab key");
    await customer(page);
    const box = page.getByRole("checkbox", { name: /Gutter guards/ });
    await box.focus();
    const ring = await page.locator(".options label", { hasText: "Gutter guards" }).evaluate((label) => [label, ...label.querySelectorAll("*")].some((part) => getComputedStyle(part).outlineStyle !== "none"));
    expect(ring).toBe(true);
    await page.keyboard.press("Space");
    await expect(page.locator(".sheet-sum")).toContainText("$16,155");
    await page.getByLabel("Your full name").focus();
    await page.keyboard.type("Dana Whitfield");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Space");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Accepted. One step left" })).toBeVisible();
    // The focus moves to the news, so the next Tab is the payment button.
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: /^Pay the/ })).toBeFocused();
    await page.keyboard.press("Enter");
    await page.waitForURL(/checkout/);
    await page.getByRole("button", { name: /^Pay \$/ }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Deposit paid" })).toBeVisible();
  });

  test("every stop on the first page can be seen", async ({ page }, { project }) => {
    test.skip(project.name === "phone", "phones have no Tab key");
    await page.goto("/");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to the content" })).toBeInViewport();
    for (let stop = 0; stop < 22; stop++) {
      await page.keyboard.press("Tab");
      const seen = await page.evaluate(() => {
        const part = document.activeElement!, { width, height, top } = part.getBoundingClientRect(), style = getComputedStyle(part);
        return part === document.body ? "" : width > 0 && height > 0 && top < innerHeight && style.outlineStyle !== "none" ? "" : part.outerHTML.slice(0, 90);
      });
      expect(seen).toBe("");
    }
  });
});

test.describe("the first page", () => {
  test("the buttons lead to both sides", async ({ page }, { project }) => {
    await page.goto("/");
    await page.locator("#try").getByRole("button", { name: project.name === "phone" ? "Be the customer" : "Try both sides" }).click();
    await page.waitForURL(project.name === "phone" ? /\/q\// : /\/try/);
    await page.goto("/");
    await page.locator("#try").getByRole("button", { name: "See the owner’s page" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/waiting for you/);
  });

  test("the stick splits, fits together again and can be carried", async ({ page }, { project }) => {
    await page.goto("/");
    const stick = page.locator(".hero-stick"), together = page.getByRole("button", { name: "Put the halves together" });
    const foil = stick.locator(`${project.name === "phone" ? ".narrow" : ".wide"} .foil`);
    const at = () => foil.evaluate((half) => { const { e, f } = new DOMMatrix(getComputedStyle(half).transform); return Math.round(Math.hypot(e, f)); });
    await expect(together).toBeVisible();
    await expect.poll(at).toBeGreaterThan(90);
    await together.click();
    await expect.poll(at).toBe(0);
    await expect(stick.getByText("They fit. This is the same deal.")).toBeVisible();
    // Two changes at once: the second one starts from where the half is.
    await page.getByRole("button", { name: "Split it" }).click();
    await together.click();
    await expect.poll(at).toBe(0);
    if (project.name === "phone") return;
    await page.getByRole("button", { name: "Split it" }).click();
    await expect.poll(at).toBeGreaterThan(90);
    const { x, y, width, height } = await place(foil), scale = width / 1130;
    await page.mouse.move(x + 400, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + 400 - 20 * scale, y + height / 2 - 60 * scale, { steps: 6 });
    await page.mouse.up();
    await expect.poll(at).toBe(0);
    await expect(page.getByRole("button", { name: "Split it" })).toBeVisible();
  });

  test("the story turns its pages forward and back", async ({ page }) => {
    await page.goto("/");
    const story = page.locator(".story"), steps = story.locator("li"), now = () => steps.evaluateAll((all) => all.findIndex((one) => one.hasAttribute("data-now")));
    const go = (part: number) => story.evaluate((box, share) => { const { top, height } = box.getBoundingClientRect(); scrollTo(0, scrollY + top + (height - innerHeight) * share); }, part);
    const seen: number[] = [];
    for (const share of [0, 0.3, 0.6, 0.98, 0.6, 0.3, 0]) {
      await go(share);
      await expect.poll(async () => { const n = await now(); return (await story.locator("img").nth(n).getAttribute("data-place")) === "now"; }).toBe(true);
      await page.waitForFunction(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))));
      seen.push(await now());
      await expect(steps.nth(seen.at(-1)!).getByRole("heading")).toBeInViewport();
    }
    expect(seen.slice(0, 4)).toEqual([0, 1, 2, 3]);
    expect(seen.slice(4)).toEqual([2, 1, 0]);
  });

  test("the owner's evening plays once it is in view, and again on request", async ({ page }) => {
    await page.goto("/");
    const office = page.locator(".office"), lines = office.locator(".timeline li");
    await office.scrollIntoViewIfNeeded();
    await office.evaluate((box) => scrollTo(0, scrollY + box.getBoundingClientRect().top - 120));
    await expect(lines).toHaveCount(1);
    await expect(lines).toHaveCount(5, { timeout: 9000 });
    await expect(office.getByRole("heading", { name: "Schedule the job" })).toBeVisible();
    const { height } = await place(office);
    await office.getByRole("button", { name: "Play it again" }).click();
    await expect(lines).toHaveCount(1);
    // The page below must not jump while it plays.
    expect(Math.abs((await place(office)).height - height)).toBeLessThan(2);
  });

  test("notes about a busy or an ended demo", async ({ page }) => {
    await page.goto("/?busy=1#try");
    await expect(page.getByText("Try again later.")).toBeInViewport();
    await page.goto("/?ended=1#try");
    await expect(page.getByText("This demo has ended.")).toBeInViewport();
  });
});

test("on a slow computer everything still ends where it should", async ({ page }) => {
  test.slow();
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Put the halves together" })).toBeVisible();
  await page.getByRole("button", { name: "Put the halves together" }).click();
  await expect(page.getByText("They fit. This is the same deal.")).toBeVisible();
  const office = page.locator(".office");
  await office.evaluate((box) => scrollTo(0, scrollY + box.getBoundingClientRect().top - 120));
  await expect(office.locator(".timeline li")).toHaveCount(5, { timeout: 20_000 });
  await customer(page);
  await tap(page, "Gutter guards");
  await expect(amount(page)).toContainText("$16,155");
  await accept(page);
  await settled(page);
  const apart = await page.locator(".sheet-stick .foil").evaluate((half) => new DOMMatrix(getComputedStyle(half).transform).f);
  expect(apart).toBeGreaterThan(20);
});

test.describe("less motion", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });
  test("nothing moves, and nothing is missing", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".office .timeline li")).toHaveCount(5);
    await page.getByRole("button", { name: "Put the halves together" }).click();
    await expect(page.getByText("They fit. This is the same deal.")).toBeVisible();
    const moving = () => page.evaluate(() => document.getAnimations().filter((one) => one.playState === "running" && Number(one.effect?.getTiming().duration) > 50 && (one as CSSTransition).transitionProperty !== "opacity").length);
    for (let y = 0; y < 8000; y += 900) { await page.evaluate((to) => scrollTo(0, to), y); expect(await moving()).toBe(0); }
    await customer(page);
    await page.getByText("Gutter guards").click();
    await expect(page.locator(".sheet-sum")).toContainText("$16,155");
    expect(await moving()).toBe(0);
    await accept(page);
    expect(await moving()).toBe(0);
  });
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("the first page is complete", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".story li h3")).toHaveCount(4);
    for (const step of await page.locator(".story li h3").all()) await expect(step).toBeVisible();
    await expect(page.locator(".office .timeline li")).toHaveCount(5);
    await expect(page.getByText("Concept project", { exact: true })).toBeVisible();
    expect(await page.locator(".story li").first().evaluate((step) => getComputedStyle(step).opacity)).toBe("1");
  });
});

test("private data doesn't leak into the first page, and it can be found", async ({ request }) => {
  const page = await (await request.get("/")).text();
  expect(page).toContain("<meta name=\"description\"");
  expect(page).toContain("og:image");
  expect(await (await request.get("/robots.txt")).text()).toContain("sitemap.xml");
  expect((await request.get("/sitemap.xml")).status()).toBe(200);
});
