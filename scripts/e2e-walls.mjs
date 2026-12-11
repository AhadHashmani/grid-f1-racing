import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { launchTestBrowser, useLocalFonts } from "./browser-test.mjs";
import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const server = await createServer({ root, server: { host: "127.0.0.1", port: 0 } });
await server.listen();

let browser;
try {
  browser = await launchTestBrowser();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await useLocalFonts(page);
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/`);
  await page.getByRole("button", { name: "Shape the track", exact: true }).click();
  await page.locator(".mode-edit").waitFor();

  const tracks = new Set();
  for (let map = 1; map <= 6; map++) {
    if (map > 1) await page.locator('button[data-mode="edit"]').click();
    await page.locator("#btn-edit-next").click();
    await page.locator("#btn-edit-train").click();
    if (map === 1) await page.locator('[data-action="auto-race"]').click();
    await page.waitForFunction(() => window.__grid?.getTrainer().fast?.frame > 0);
    const sample = await page.evaluate(async () => {
      const game = window.__grid;
      let worst = 0;
      let movingSamples = 0;
      let frame = game.getTrainer().fast.frame;
      for (let i = 0; i < 24; i++) {
        await new Promise(requestAnimationFrame);
        const nextFrame = game.getTrainer().fast.frame;
        if (nextFrame !== frame && game.snap().alive > 0) {
          frame = nextFrame;
          movingSamples++;
          worst = Math.max(worst, game.maxWallOvershoot());
        }
      }
      return { worst, movingSamples, track: game.getDriveTrack().hash() };
    });
    assert.ok(sample.movingSamples >= 12, `map ${map} advanced only ${sample.movingSamples} sample frames`);
    const scenery = await page.evaluate(() => window.__grid.sceneryClearance());
    assert.ok(scenery.total > 30 && scenery.blocked === 0, "track props clear the whole circuit");
    assert.ok(sample.worst <= 0.12, `map ${map} exceeded wall margin by ${sample.worst.toFixed(4)} m`);
    tracks.add(sample.track);
    console.log(`OK  layout ${map}: max overshoot ${sample.worst.toFixed(4)} m over ${sample.movingSamples} frames`);
  }
  assert.equal(tracks.size, 6, "the wall smoke checked six distinct layouts");
  assert.deepEqual(errors, [], "browser errors");
} finally {
  await browser?.close();
  await server.close();
}
