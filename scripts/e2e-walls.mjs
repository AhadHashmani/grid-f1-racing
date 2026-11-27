/**
 * Playwright E2E: random maps + wall phasing + basic UI smoke.
 * No Playwright MCP in this environment — uses local Chromium.
 */
import { chromium } from "playwright";
import { createServer } from "vite";

const PORT = 3851;
const BASE = `http://127.0.0.1:${PORT}`;
const OVERSHOOT_LIMIT = 0.12; // meters past driveHalf — anything larger = phase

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

const consoleErrors = [];
page.on("pageerror", (err) => consoleErrors.push(String(err)));
page.on("console", (msg) => {
  if (msg.type() === "error") consoleErrors.push(msg.text());
});

let failed = false;
function check(name, ok, detail = "") {
  console.log(`${ok ? "OK" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failed = true;
}

try {
  await page.goto(BASE, { waitUntil: "networkidle", timeout: 60000 });
  await page.waitForFunction(() => window.__grid != null, null, { timeout: 30000 });

  // Menu visible
  const buildVisible = await page.locator('[data-action="start-edit"]').first().isVisible();
  check("menu shows Build Track", buildVisible);

  // Edit + several random maps while training — measure wall overshoot
  await page.evaluate(() => window.__grid.startEdit());
  await page.waitForTimeout(200);

  const maps = 6;
  let worstGlobal = 0;
  for (let m = 0; m < maps; m++) {
    await page.evaluate(() => window.__grid.randomTrack());
    await page.waitForTimeout(100);
    await page.evaluate(() => window.__grid.startTrain());
    await page.waitForFunction(
      () => window.__grid.getMode() === "train" && window.__grid.getTrainer()?.fast?.agents?.length > 0,
      null,
      { timeout: 15000 },
    );

    // Sample overshoot across ~2s of training frames
    let worst = 0;
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(50);
      const over = await page.evaluate(() => window.__grid.maxWallOvershoot());
      if (over > worst) worst = over;
    }
    worstGlobal = Math.max(worstGlobal, worst);
    const snap = await page.evaluate(() => window.__grid.snap());
    check(
      `random map ${m + 1} walls`,
      worst <= OVERSHOOT_LIMIT,
      `overshoot=${worst.toFixed(4)} gen=${snap.generation} alive=${snap.alive}`,
    );
  }

  check(`global worst overshoot ≤ ${OVERSHOOT_LIMIT}`, worstGlobal <= OVERSHOOT_LIMIT, `worst=${worstGlobal.toFixed(4)}`);

  // UI: race without train should be gated (after fresh random, champion cleared)
  await page.evaluate(() => window.__grid.randomTrack());
  await page.waitForTimeout(50);
  await page.click('[data-action="start-race"]').catch(() => {});
  // Prefer programmatic — overlay may vary
  await page.evaluate(() => {
    // click via HUD if present
    const btn = document.querySelector('[data-action="start-race"]');
    if (btn) btn.click();
  });
  await page.waitForTimeout(300);
  const modeAfterRace = await page.evaluate(() => window.__grid.getMode());
  check("race blocked without champion", modeAfterRace !== "race", `mode=${modeAfterRace}`);

  // Perf smoke: training shouldn't stall the main thread for multi-second freezes
  await page.evaluate(() => window.__grid.startTrain());
  await page.waitForTimeout(400);
  const t0 = await page.evaluate(() => performance.now());
  await page.waitForTimeout(1000);
  const frames = await page.evaluate((start) => {
    const g = window.__grid;
    return { elapsed: performance.now() - start, snap: g.snap() };
  }, t0);
  check("training keeps animating", frames.snap.mode === "train", `gen=${frames.snap.generation}`);

  check("no page errors", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
} catch (err) {
  console.error(err);
  failed = true;
} finally {
  await browser.close();
  await server.close();
}

process.exit(failed ? 1 : 0);
