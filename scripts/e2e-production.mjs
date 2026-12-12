import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { launchTestBrowser, useLocalFonts } from "./browser-test.mjs";
import { preview } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const browser = await launchTestBrowser();

async function withProductionPage(base, viewport, check) {
  const build = process.env.GRID_TEST_DIST ? { outDir: process.env.GRID_TEST_DIST } : undefined;
  const server = await preview({ root, base, build, preview: { host: "127.0.0.1", port: 0 } });
  let page;
  const failures = [];
  try {
    page = await browser.newPage({ viewport });
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    page.on("pageerror", (error) => failures.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") failures.push(message.text());
    });
    page.on("response", (response) => {
      if (response.url().startsWith(origin) && response.status() >= 400) {
        failures.push(`${response.status()} ${response.url()}`);
      }
    });
    await useLocalFonts(page);
    let releaseEntry;
    const entryReady = new Promise((resolve) => { releaseEntry = resolve; });
    await page.route("**/assets/index-*.js", async (route) => {
      await entryReady;
      await route.continue();
    });
    try {
      await page.goto(`${origin}${base}`, { waitUntil: "commit" });
      const wordmark = page.locator(".boot-wordmark");
      await wordmark.waitFor();
      assert.equal(await wordmark.textContent(), "GRID");
      const fits = await wordmark.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const [line, ...extra] = range.getClientRects();
        return extra.length === 0 && line.left >= 0 && line.right <= window.innerWidth;
      });
      assert.ok(fits, "the complete loading wordmark fits on one line");
    } finally {
      releaseEntry();
    }
    await page.locator(".boot").waitFor({ state: "detached" });
    await page.getByRole("heading", { name: "GRID", exact: true }).waitFor();
    const canvas = page.locator("#app canvas");
    await canvas.waitFor();
    const faviconURL = await page.locator('link[rel="icon"]').evaluate((element) => element.href);
    assert.equal(new URL(faviconURL).pathname, `${base}favicon.svg`);
    const favicon = await page.request.get(faviconURL);
    assert.equal(favicon.status(), 200);
    assert.match(await favicon.text(), /<svg\b/);
    await check(page);
    assert.deepEqual(failures, [], `browser errors at ${base}`);
    console.log(`OK  production build at ${base} (${viewport.width}×${viewport.height})`);
  } catch (error) {
    if (failures.length) console.error(failures.join("\n"));
    throw error;
  } finally {
    await page?.close();
    await server.close();
  }
}

try {
  await withProductionPage("/", { width: 1280, height: 800 }, async (page) => {
    await page.getByRole("button", { name: "Watch the cars learn", exact: true }).waitFor();
  });

  await withProductionPage("/grid-f1-racing/", { width: 320, height: 740 }, async (page) => {
    await page.getByRole("button", { name: "Shape the track", exact: true }).click();
    const actions = page.locator(".edit-coach button");
    assert.ok(await actions.count() > 0, "the editor actions are present");
    for (const action of await actions.all()) {
      const bounds = await action.boundingBox();
      assert.ok(bounds, "the editor action is visible");
      const fits = bounds.x >= 0 && bounds.x + bounds.width <= 320 && bounds.y >= 0 && bounds.y + bounds.height <= 740;
      assert.ok(fits, `${await action.innerText()} fits on screen`);
    }
    const circuit = page.locator("#active-circuit");
    await circuit.waitFor();
    const firstCircuit = await circuit.innerText();
    assert.ok(firstCircuit.trim(), "the current circuit is named in Build");
    await page.locator('#edit-coach [data-action="show-circuits"]').click();
    await page.locator('[data-action="circuit:suzuka"]').click();
    await page.locator(".mode-edit").waitFor();
    const nextCircuit = await circuit.innerText();
    assert.notEqual(nextCircuit, firstCircuit, "Selecting a circuit keeps Build open");
    assert.equal(nextCircuit, "Suzuka");
    await page.locator("#btn-edit-train").click();
    await page.locator(".mode-train").waitFor();
    assert.equal(await circuit.innerText(), nextCircuit, "Training keeps the selected circuit visible");

    const meter = await page.locator("#learn-meter").boundingBox();
    const actionsBar = await page.locator("#cockpit-actions").boundingBox();
    assert.ok(meter && actionsBar, "the progress and actions are visible");
    assert.ok(meter.height < 120, `the progress panel is ${meter.height}px tall`);
    assert.ok(meter.y >= actionsBar.y + actionsBar.height, "the progress panel clears the action buttons");
    assert.equal(await page.getByRole("complementary", { name: "Driver telemetry" }).isVisible(), false);
    assert.equal(await page.locator("#btn-fast-learn").innerText(), "Playback 4×");
    const report = page.getByRole("dialog", { name: "Training report" });
    await report.waitFor({ timeout: 100000 });
    await report.getByText(/Race starts in/).waitFor();
    const table = await report.getByRole("table").boundingBox();
    assert.ok(table && table.x >= 0 && table.x + table.width <= 320, "the full standings fit on mobile");
    for (const action of await report.getByRole("button").all()) {
      const bounds = await action.boundingBox();
      assert.ok(bounds && bounds.y >= 0 && bounds.y + bounds.height <= 740, "report actions fit without scrolling");
    }
    await page.locator(".mode-race").waitFor({ timeout: 30000 });
    await page.waitForFunction(() => window.__grid.impactEffectsReady(), null, { timeout: 25000 });
    const telemetry = page.getByRole("complementary", { name: "Driver telemetry" });
    await telemetry.getByText("Top speed").waitFor();
    const hud = await telemetry.boundingBox();
    assert.ok(hud && hud.x >= 0 && hud.x + hud.width <= 320, "race telemetry fits on mobile");
    await page.locator("#start-lights").waitFor({ state: "hidden" });
    await page.keyboard.down("ArrowUp");
    try {
      await page.waitForFunction(() => window.__grid.raceSnapshot()?.speed > 12, null, { timeout: 12000 });
      assert.ok(Number(await page.locator("#stat-speed").innerText()) > 35);
    } finally {
      await page.keyboard.up("ArrowUp");
    }
  });
} finally {
  await browser.close();
}
