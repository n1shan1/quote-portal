// Takes the pictures of the first page, of link previews and of the README: npm run build && npm run pictures
import { mkdir } from "node:fs/promises";
import { chromium } from "@playwright/test";
import sharp from "sharp";
import { demo, serve } from "./serve.mjs";

const { base, stop } = await serve(), browser = await chromium.launch();
await Promise.all(["public/story", "docs/media"].map((path) => mkdir(path, { recursive: true })));
const webp = (file, picture) => sharp(picture).webp({ quality: 84 }).toFile(file);
const wait = (page, ms = 1700) => page.waitForTimeout(ms);
const open = async (options) => { const page = await (await browser.newContext(options)).newPage(); page.setDefaultTimeout(10_000); return page; };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, DESK = { viewport: { width: 1440, height: 900 } };

/** The customer's way on a phone: the four pictures of the first page. */
async function story() {
  const page = await open(PHONE);
  await page.addInitScript(() => addEventListener("DOMContentLoaded", () => document.head.append(Object.assign(document.createElement("style"), { textContent: ".demo-bar { display: none !important; }" }))));
  const keep = async (name) => { await wait(page); await webp(`public/story/${name}.webp`, await page.screenshot()); };
  await demo(page, base, "customer");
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
  await page.waitForURL(/checkout/);
  await webp("docs/media/phone-checkout.webp", await page.screenshot());
  await page.getByRole("button", { name: /^Pay \$/ }).click();
  await page.getByText("Deposit paid").waitFor();
  await keep(4);
}

/** The picture that messengers show next to a link. */
async function preview() {
  const page = await open({ viewport: { width: 1200, height: 630 }, reducedMotion: "reduce" });
  await page.goto(base);
  await page.addStyleTag({ content: ".site-head nav, .hero-side, .hero-note { display: none !important; } .hero#top { min-height: 100svh; padding-top: 1.5rem; align-content: start; gap: 3.5rem; } .hero h1 { font-size: 5.6rem; }" });
  await wait(page, 2600);
  await page.screenshot({ path: "src/app/opengraph-image.png" });
}

async function desk() {
  const page = await open(DESK), keep = async (name) => webp(`docs/media/${name}.webp`, await page.screenshot());
  await page.goto(base);
  await wait(page, 3000);
  await keep("desktop-first-page");
  await demo(page, base, "owner");
  await wait(page, 600);
  await keep("desktop-owner-list");
  await demo(page, base, "both");
  await wait(page, 2500);
  const phone = page.frameLocator(".try-phone iframe");
  await phone.getByText("Gutter guards").click();
  await phone.getByLabel("Your full name").fill("Dana Whitfield");
  await phone.locator(".agree").click();
  await phone.getByRole("button", { name: /Accept for/ }).click();
  await wait(page, 4000);
  await keep("desktop-both-sides");
}
async function phone() {
  const page = await open(PHONE);
  await page.goto(base);
  await wait(page, 3000);
  await webp("docs/media/phone-first-page.webp", await page.screenshot());
  await demo(page, base, "owner");
  await webp("docs/media/phone-owner-list.webp", await page.screenshot());
}

try { await Promise.all([story(), preview()]); await Promise.all([desk(), phone()]); } finally { await browser.close(); stop(); }
