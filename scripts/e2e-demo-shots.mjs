/**
 * Capture walkthrough screenshots: random map + training swarm vs walls.
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";

const PORT = 3853;
const OUT = process.env.GRID_DEMO_OUTPUT || join(tmpdir(), "grid-demo-shots");
mkdirSync(OUT, { recursive: true });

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
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
await page.goto(`http://127.0.0.1:${PORT}`, { waitUntil: "networkidle", timeout: 60000 });
await page.waitForFunction(() => window.__grid != null, null, { timeout: 30000 });

await page.evaluate(() => window.__grid.startEdit());
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/grid-build-mode.png`, type: "png" });

await page.evaluate(() => window.__grid.randomTrack());
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/grid-random-track-walls.png`, type: "png" });

await page.evaluate(() => window.__grid.startTrain());
await page.waitForFunction(
  () => window.__grid.getMode() === "train" && window.__grid.getTrainer()?.fast?.agents?.length > 0,
  null,
  { timeout: 15000 },
);
await page.waitForTimeout(1800);
const snap = await page.evaluate(() => window.__grid.snap());
await page.screenshot({ path: `${OUT}/grid-train-swarm-walls.png`, type: "png" });

console.log(JSON.stringify({ snap, shots: ["grid-build-mode.png", "grid-random-track-walls.png", "grid-train-swarm-walls.png"] }));

await browser.close();
await server.close();
process.exit(snap.overshoot > 0.12 ? 1 : 0);
