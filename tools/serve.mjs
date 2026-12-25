// Starts the built app with a database of its own, for pictures and recordings. Run "npm run build" first.
import { spawn } from "node:child_process";
import { rm } from "node:fs/promises";

const PORT = 3141, base = `http://localhost:${PORT}`, data = "data/pictures";

export async function serve() {
  await rm(data, { recursive: true, force: true });
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--port", String(PORT)], {
    env: { ...process.env, SITE_URL: base, DATA_DIR: data, DEMO_START_LIMIT: "500", STRIPE_SECRET_KEY: "" }, stdio: "ignore",
  });
  for (let tries = 0; tries < 60; tries++) {
    if (await fetch(base).then((answer) => answer.ok, () => false)) return { base, stop: () => server.kill() };
    await new Promise((done) => setTimeout(done, 250));
  }
  server.kill();
  throw new Error("The app didn't start. Is it built?");
}

/** Starts a demo the way the buttons of the first page do. */
export async function demo(page, base, as) {
  const answer = await page.request.post(`${base}/demo`, { form: { as, again: "1" }, maxRedirects: 0 });
  await page.goto(base + answer.headers().location);
}
