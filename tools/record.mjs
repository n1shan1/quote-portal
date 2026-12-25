// Records the demo in under a minute: npm run build && npm run record
import { mkdir } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { serve } from "./serve.mjs";

const { base, stop } = await serve(), browser = await chromium.launch(), size = { width: 1440, height: 900 };
await mkdir("docs/media", { recursive: true });
const page = await (await browser.newContext({ viewport: size })).newPage();
page.setDefaultTimeout(10_000);

// A pointer that can be seen. The outer page draws it above both frames, where the recorder says.
await page.addInitScript(() => {
  if (window.self !== window.top) return;
  addEventListener("DOMContentLoaded", () => {
    const hand = Object.assign(document.createElement("div"), { innerHTML: '<svg width="26" height="32" viewBox="0 0 26 32"><path d="M2 2v24l6.500-6 4.200 9.500 4.600-2-4.200-9.300H22z" fill="#0c2f2a" stroke="#fff" stroke-width="2"/></svg>' });
    hand.style.cssText = "position:fixed;left:-2px;top:-2px;z-index:99999;pointer-events:none;transform:translate(-50px, -50px);";
    document.documentElement.append(hand);
    window.showHand = (x, y) => { hand.style.transform = `translate(${x}px, ${y}px)`; };
  });
});
const move = (x, y) => Promise.all([page.mouse.move(x, y), page.evaluate(([left, top]) => window.showHand?.(left, top), [x, y])]);
let at = { x: 900, y: 560 };
async function to(x, y, ms = 520) {
  const from = at, began = Date.now();
  for (let t = 0; t < 1;) {
    t = Math.min(1, (Date.now() - began) / ms);
    const e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
    await move(from.x + (x - from.x) * e, from.y + (y - from.y) * e);
    await page.waitForTimeout(12);
  }
  at = { x, y };
}
/** Scrolls inside a frame or the page as a hand on a wheel does. */
async function bring(target, offset = 300, ms = 900) {
  await target.evaluate((part, [edge, time]) => new Promise((done) => {
    const from = scrollY, way = part.getBoundingClientRect().top - edge, began = performance.now();
    const step = (now) => { const t = Math.min(1, (now - began) / time), e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2; scrollTo(0, from + way * e); if (t < 1) requestAnimationFrame(step); else done(); };
    requestAnimationFrame(step);
  }), [offset, ms]);
}
async function press(target, ms) {
  const box = await target.boundingBox();
  await to(box.x + Math.min(box.width / 2, 120), box.y + box.height / 2, ms);
  await page.mouse.down(); await page.waitForTimeout(70); await page.mouse.up();
}
const rest = (ms) => page.waitForTimeout(ms);

try {
  await page.goto(base);
  await move(at.x, at.y);
  await page.screencast.start({ path: "docs/media/demo.webm", size, quality: 100 });
  const began = Date.now();
  // The first page: the stick is cut, splits and is put together again by hand.
  await rest(3400);
  const foil = await page.locator(".hero-stick .wide .foil").boundingBox();
  await to(foil.x + 700, foil.y + foil.height / 2, 600);
  await page.mouse.down();
  const k = foil.width / 1130;
  await to(at.x - 30 * k, at.y - 86 * k, 900);
  await page.mouse.up();
  await rest(1100);
  await press(page.locator("#try").getByRole("button", { name: "Try both sides" }));
  await page.waitForURL(/try/);
  await move(at.x, at.y);
  const phone = page.frameLocator(".try-phone iframe"), office = page.frameLocator(".try-office iframe");
  await office.getByText("Dana opened the quote", { exact: true }).waitFor();
  await rest(1500);
  // The customer picks, signs and pays. The owner's page follows by itself.
  await to(230, 600, 500);
  await bring(phone.getByRole("heading", { name: "Add what you like" }), 60, 1300);
  await press(phone.locator(".options label", { hasText: "Thicker shingles" }));
  await rest(650);
  await press(phone.locator(".options label", { hasText: "Gutter guards" }), 400);
  await office.getByText(/Thicker shingles, Gutter guards/).waitFor();
  await rest(1500);
  await bring(phone.getByRole("heading", { name: "Accept the quote" }), 90, 1300);
  await press(phone.getByLabel("Your full name"));
  await page.keyboard.type("Dana Whitfield", { delay: 65 });
  await press(phone.locator(".agree .tick"));
  await rest(500);
  await press(phone.getByRole("button", { name: /^Accept for/ }));
  await phone.getByText("One step left").waitFor();
  await rest(3800);
  await bring(phone.getByRole("button", { name: /^Pay the/ }), 560, 700);
  await press(phone.getByRole("button", { name: /^Pay the/ }));
  await phone.getByText("Test cards", { exact: true }).waitFor();
  await rest(1400);
  await bring(phone.getByRole("button", { name: /^Pay \$/ }), 560, 700);
  await press(phone.getByRole("button", { name: /^Pay \$/ }));
  await phone.getByRole("heading", { name: "Deposit paid" }).waitFor();
  await office.getByRole("heading", { name: "Schedule the job" }).waitFor();
  await rest(2200);
  // The owner's next step.
  await press(office.getByLabel("Start day"), 800);
  const day = new Date(Date.now() + 18 * 86_400_000).toISOString().slice(0, 10);
  await office.getByLabel("Start day").fill(day);
  await rest(700);
  await press(office.getByRole("button", { name: "Schedule" }));
  await office.getByText("You scheduled the job").waitFor();
  await phone.getByRole("heading", { name: /^We start on/ }).waitFor();
  await rest(3200);
  await page.goto(`${base}/#safe`);
  await move(at.x, at.y);
  await rest(3600);
  await bring(page.getByRole("heading", { name: "Send yourself a quote" }), 420, 1600);
  await rest(2200);
  console.log(`${((Date.now() - began) / 1000).toFixed(1)} seconds`);
  await page.screencast.stop();
} finally { await browser.close(); stop(); }

