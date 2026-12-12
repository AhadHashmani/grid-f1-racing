import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { launchTestBrowser, useLocalFonts } from "./browser-test.mjs";

const host = "127.0.0.1";
const root = fileURLToPath(new URL("..", import.meta.url));
const server = await createServer({ root, server: { host, port: 0, hmr: false } });
await server.listen();
const port = server.httpServer.address().port;

let browser;
try {
  browser = await launchTestBrowser();
  const page = await browser.newPage({ viewport: { width: 1024, height: 720 } });
  page.setDefaultTimeout(45000);
  await useLocalFonts(page);
  const pageErrors = [];
  const consoleWarnings = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "warning") consoleWarnings.push(message.text());
    if (message.type() === "error") {
      pageErrors.push(message.text());
    }
  });
  const getMode = () => page.evaluate(() => window.__grid.getMode());
  const getHandles = () => page.evaluate(() => window.__grid.editorHandles());
  const trackCoordinates = (handles) => handles.map(({ trackX, trackZ }) => [trackX, trackZ]);
  const checkHandleAccess = async () => {
    const blocked = await page.evaluate(() => {
      const canvas = document.querySelector("canvas");
      return window.__grid.editorHandles().filter(({ x, y }) => document.elementFromPoint(x, y) !== canvas);
    });
    assert.deepEqual(blocked, [], "Every editor handle must be visible and reachable");
    const scenery = await page.evaluate(() => window.__grid.sceneryClearance());
    assert.ok(scenery.total > 30, "the scenery has visible props");
    assert.equal(scenery.blocked, 0, "prop footprints have room behind all barriers");
  };

  await page.goto(`http://${host}:${port}`, { waitUntil: "domcontentloaded" });
  const shapeTrack = page.getByRole("button", { name: "Shape the track", exact: true });
  const startupAlert = page.getByRole("alert");
  await shapeTrack.or(startupAlert).first().waitFor({ timeout: 30000 });
  assert.equal(await startupAlert.isVisible(), false, pageErrors.join("\n"));
  await shapeTrack.click();
  assert.equal(await getMode(), "edit");
  await checkHandleAccess();

  const startHandle = (await getHandles())[1];
  await page.mouse.move(startHandle.x, startHandle.y);
  await page.mouse.down();
  await page.mouse.move(startHandle.x + 30, startHandle.y, { steps: 6 });
  const duringDrag = (await getHandles())[1];
  assert.ok(Math.abs(duringDrag.x - startHandle.x - 30) < 2, "The camera must stay still while dragging");
  await page.mouse.up();
  const editedHandles = await getHandles();
  const movedHandle = editedHandles[1];
  assert.ok(Math.abs(movedHandle.trackX - startHandle.trackX) > 1, "Dragging must move the track control point");
  console.log("OK  Desktop editor fits the control points and responds to dragging");

  await page.locator("#btn-edit-next").click();
  assert.equal(await getMode(), "edit", "Next must keep the editor open");
  const nextHandles = await getHandles();
  assert.notDeepEqual(trackCoordinates(nextHandles), trackCoordinates(editedHandles), "Next must change the circuit");
  await checkHandleAccess();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => {
    const canvas = document.querySelector("canvas");
    const { width } = canvas.getBoundingClientRect();
    return width === 390 && window.__grid.editorHandles().every(({ x }) => x > 0 && x < width);
  });
  await checkHandleAccess();
  await page.locator("#btn-edit-random").click();
  assert.equal(await getMode(), "edit", "Random must keep the editor open");
  assert.notDeepEqual(trackCoordinates(await getHandles()), trackCoordinates(nextHandles), "Random must change the circuit");
  await checkHandleAccess();
  await page.locator('#edit-coach [data-action="show-circuits"]').click();
  await page.locator('[data-action="circuit:suzuka"]').click();
  assert.equal(await getMode(), "edit", "Choosing a named circuit must keep the editor open");
  assert.equal(await page.locator("#active-circuit").textContent(), "Suzuka");
  await checkHandleAccess();
  console.log("OK  Mobile editor fits all handles after changing circuits");

  await page.locator('#edit-coach [data-action="reset-track"]').click();
  await page.locator("#btn-edit-train").click();
  assert.equal(await getMode(), "train");
  const autoRace = page.locator('[data-action="auto-race"]');
  await autoRace.click();
  assert.equal(await autoRace.getAttribute("aria-pressed"), "false");
  const labToggle = page.getByText("Learning Lab", { exact: true });
  const wallSensors = page.getByText("21 wall sensors", { exact: false });
  if (!(await wallSensors.isVisible())) await labToggle.click();
  await wallSensors.waitFor();
  await page.getByText("Forward clearance", { exact: true }).waitFor();
  await page.getByText("Trial success", { exact: true }).waitFor();
  assert.equal(await page.locator(".lab-rays span").count(), 21);
  assert.equal(await page.locator(".lab-features b").count(), 7);
  assert.equal(await page.locator(".lab-neurons span").count(), 24);
  await page.locator('.lab-rays [title^="Sensor 1 ·"]').waitFor();
  const beforeFocus = await page.evaluate(() => window.__grid.cameraSnapshot());
  await page.getByRole("button", { name: "Watch a coach" }).click();
  await page.getByText(/Coach \d+ · Coach drives/).waitFor();
  await page.getByRole("button", { name: "Watch a learner" }).click();
  await page.getByText(/Learner \d+/).waitFor();
  assert.equal(beforeFocus.style, "swarm");
  assert.equal(await page.evaluate(() => window.__grid.cameraSnapshot().style), "swarm");
  await labToggle.click();
  await page.waitForFunction(() => {
    const session = window.__grid.trainingSnapshot();
    return session?.elapsed >= 4 && session.renderedCrashes > 0;
  });
  assert.equal(await getMode(), "train", "the opening seconds stay on track");
  assert.equal(await page.evaluate(() => window.__grid.isRaceReady()), false);
  const early = await page.evaluate(() => window.__grid.trainingSnapshot());
  assert.ok(early.crashes > 0 && early.renderedCrashes > 0, "wall hits show sparks in the live swarm");
  if (process.env.GRID_SCREENSHOTS) {
    await labToggle.click();
    await page.screenshot({ path: `${process.env.GRID_SCREENSHOTS}/learning-mobile.png` });
    await labToggle.click();
  }
  const playback = page.locator("#btn-fast-learn");
  assert.equal(await playback.innerText(), "Playback 4×", "accelerated playback is the default");
  await playback.click();
  assert.equal(await playback.innerText(), "Playback 8×");
  await playback.click();
  assert.equal(await playback.innerText(), "Playback 4×");
  const report = page.getByRole("dialog", { name: "Training report" });
  await report.waitFor({ timeout: 100000 });
  const training = await page.evaluate(() => window.__grid.trainingSnapshot());
  assert.ok(training.elapsed <= training.timeLimit);
  assert.ok(training.elapsed >= training.lapWindow, "fast learn keeps the full visible session");
  assert.ok(training.cleanLaps >= 1, "practice actually completes a lap");
  assert.ok(training.paceTrials >= 12 && training.paceCleanTrials > 0, "the champion came from timed clean-lap search");
  assert.ok(training.drivers.some(({ attempts, crashes, updates, lessons }) => attempts > 1 && crashes > 0 && updates > 0 && lessons > 0));
  assert.equal(training.crashes, training.drivers.reduce((sum, row) => sum + row.crashes, 0));
  assert.equal(await report.locator("tbody tr").count(), training.drivers.length);
  assert.equal(await report.locator("tbody tr").first().locator("td").first().innerText().then(value => value.endsWith(" s")), true);
  const allRows = await report.locator("tbody tr td:nth-child(2)").allTextContents();
  const laps = allRows.filter(value => value.endsWith(" s")).map(Number.parseFloat);
  assert.deepEqual(laps, [...laps].sort((a, b) => a - b), "clean laps are sorted by time");
  assert.equal(await getMode(), "train", "opting out keeps the finished report open");
  assert.equal(await report.getByText("Auto race paused").isVisible(), true);
  if (process.env.GRID_SCREENSHOTS) {
    await page.screenshot({ path: `${process.env.GRID_SCREENSHOTS}/training-report-mobile.png` });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.screenshot({ path: `${process.env.GRID_SCREENSHOTS}/training-report-desktop.png` });
  }
  const view = report.getByRole("combobox", { name: "Report view" });
  await view.selectOption("drivers");
  assert.equal(await report.getByRole("table", { name: /Per-driver/ }).locator("tbody tr").count(), training.drivers.length);
  await view.selectOption("trials");
  assert.equal(await report.getByRole("table", { name: /each timed trial/ }).locator("tbody tr").count(), training.paceTrials);
  await view.selectOption("session");
  await report.getByText("Wall hits in sector 3").waitFor();
  await view.selectOption("standings");
  await report.getByRole("button", { name: "Race champion" }).click();
  await page.locator(".mode-race").waitFor();
  console.log("OK  Live crashes, coach corrections, full practice window, and ranked training report");
  const cameraButton = page.getByRole("button", { name: "Camera · Chase" });
  await cameraButton.click();
  await page.getByRole("button", { name: "Camera · Hood" }).waitFor();
  await page.keyboard.press("c");
  await cameraButton.waitFor();
  assert.equal(await page.locator("#stat-gap").textContent(), "Level");
  await page.locator("#start-lights").waitFor({ state: "hidden" });
  const rollingSpeed = await page.locator("#stat-speed").textContent();
  await page.keyboard.down("ArrowUp");
  try {
    await page.waitForFunction((speed) => Number(document.querySelector("#stat-speed").textContent) > speed + 5,
      Number(rollingSpeed));
  } finally {
    await page.keyboard.up("ArrowUp");
  }
  await page.waitForFunction(() => window.__grid.impactEffectsReady());
  await page.setViewportSize({ width: 1280, height: 800 });
  const hud = page.getByRole("complementary", { name: "Driver telemetry" });
  await hud.getByText("Split vs bot").waitFor();
  await hud.getByText("Lap distance left").waitFor();
  await hud.getByText("Average speed").waitFor();
  await page.getByRole("complementary", { name: "Your sector times" }).waitFor();
  await page.keyboard.down("ArrowUp");
  try {
    await page.waitForFunction(() => window.__grid.raceSnapshot()?.contacts > 0);
    const hit = await page.evaluate(() => window.__grid.raceSnapshot());
    await page.waitForFunction(() => window.__grid.raceSnapshot()?.effekseerBursts > 0, null, { timeout: 10000 });
    await page.waitForFunction((seconds) => window.__grid.raceSnapshot()?.sessionTime > seconds + 0.2, hit.sessionTime);
    assert.equal(await getMode(), "race", "the race survives a wall impact");
    assert.ok(await page.locator("#race-contacts").textContent() !== "0");
    const camera = await page.evaluate(() => window.__grid.cameraSnapshot());
    assert.ok(camera.position[1] >= camera.floor + 1.5, "chase lens clears the road");
    const side = (camera.position[0] - camera.car[0]) * Math.cos(camera.yaw)
      - (camera.position[2] - camera.car[2]) * Math.sin(camera.yaw);
    assert.ok(Math.abs(side) < 1e-6, "chase lens centers behind the car after impact");
  } finally {
    await page.keyboard.up("ArrowUp");
  }
  if (process.env.GRID_SCREENSHOTS) await page.screenshot({ path: `${process.env.GRID_SCREENSHOTS}/race-desktop.png` });
  console.log("OK  Desktop race HUD, live impact engines, wall recovery, and camera clearance");
  const validatedLap = await page.evaluate(() => window.__grid.getTrainer().bestLapTime);
  assert.ok(validatedLap > 0, "The learned driver must have a recorded lap time");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#home-race").click();
  assert.equal(await getMode(), "race", "Reloading must restore the saved champion");
  assert.equal(await page.evaluate(() => window.__grid.getTrainer().bestLapTime), validatedLap);
  assert.deepEqual(pageErrors, [], consoleWarnings.join("\n"));
  console.log("OK  Training unlocks the champion and race, and reloads the validated lap");
} finally {
  await browser?.close();
  await server.close();
}
