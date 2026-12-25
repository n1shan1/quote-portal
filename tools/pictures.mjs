// Takes the pictures of the landing page from the running app: node tools/pictures.mjs http://localhost:3020
import { chromium } from "@playwright/test";
import sharp from "sharp";

const base = process.argv[2] ?? "http://localhost:3020";
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
page.setDefaultTimeout(10_000);
await page.addInitScript(() => addEventListener("DOMContentLoaded", () => document.head.append(Object.assign(document.createElement("style"), { textContent: ".demo-bar { display: none !important; }" }))));
const keep = async (name) => { await page.waitForTimeout(1600); await sharp(await page.screenshot()).webp({ quality: 82 }).toFile(`public/story/${name}.webp`); };

await page.goto(base);
await page.evaluate(() => { const form = Object.assign(document.createElement("form"), { method: "post", action: "/demo" }); form.innerHTML = '<input name="as" value="customer"><input name="again" value="1">'; document.body.append(form); form.submit(); });
await page.waitForURL(/\/q\//);
await keep(1);
await page.getByText("Thicker shingles").click();
await page.getByText("Gutter guards").click();
await page.getByRole("heading", { name: "Add what you like" }).evaluate((part) => scrollTo(0, part.getBoundingClientRect().top + scrollY - 60));
await keep(2);
await page.getByLabel("Your full name").fill("Dana Whitfield");
await page.locator(".agree").click();
await page.getByRole("button", { name: /Accept for/ }).click();
await page.getByText("One step left").waitFor();
await keep(3);
await page.getByRole("button", { name: /Pay the/ }).click();
await page.getByRole("button", { name: /^Pay \$/ }).click();
await page.getByText("Deposit paid").waitFor();
await keep(4);

// The picture that messengers show next to a link to the first page.
const wide = await (await browser.newContext({ viewport: { width: 1200, height: 630 }, reducedMotion: "reduce" })).newPage();
await wide.goto(base);
await wide.addStyleTag({ content: ".site-head nav, .hero-side, .hero-note { display: none !important; } .hero#top { min-height: 100svh; padding-top: 1.5rem; align-content: space-between; } .hero h1 { font-size: 5.6rem; }" });
await wide.waitForTimeout(2600);
await wide.screenshot({ path: "src/app/opengraph-image.png" });
await browser.close();
