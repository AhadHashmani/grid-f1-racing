/**
 * Playwright: Random Circuit → Train starts training; no skip path.
 * Bar / race-ready only after a real lap (or after enough training time).
 */
import { chromium } from "playwright";
import { createServer } from "vite";

const PORT = 3855;
const root = new URL("..", import.meta.url).pathname;
const server = await createServer({
  root,
  server: { host: "127.0.0.1", port: PORT, strictPort: true },
});
await server.listen();

const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
let failed = false;
const check = (n, ok, d = "") => {
  console.log(`${ok ? "OK" : "FAIL"}  ${n}${d ? ` — ${d}` : ""}`);
  if (!ok) failed = true;
};

await page.goto(`http://127.0.0.1:${PORT}`, { waitUntil: "networkidle", timeout: 60000 });
await page.waitForFunction(() => window.__grid != null, null, { timeout: 30000 });

await page.evaluate(() => window.__grid.startEdit());
await page.waitForTimeout(200);
await page.evaluate(() => window.__grid.randomTrack());
await page.waitForFunction(() => window.__grid.getMode() === "train", null, { timeout: 10000 });
check("random layout auto-starts train", true);

const skipExists = await page.evaluate(() => !!document.querySelector('[data-action="skip-train"]'));
check("no skip-train control", !skipExists);

// Fast-forward training until race-ready (or timeout)
let ready = false;
for (let i = 0; i < 90; i++) {
  await page.evaluate(() => {
    const g = window.__grid;
    if (!g.getTrainer()?.fastLearn) g.fastLearn();
  });
  await page.waitForTimeout(400);
  ready = await page.evaluate(() => window.__grid.isRaceReady());
  if (ready) break;
}
const prog = await page.evaluate(() => window.__grid.trainingProgress());
check("training reaches race-ready", ready, `prog=${prog}`);
check("progress is 100% when ready", !ready || prog >= 1, `prog=${prog}`);

await browser.close();
await server.close();
process.exit(failed ? 1 : 0);
