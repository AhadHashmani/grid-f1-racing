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
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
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
  };

  await page.goto(`http://${host}:${port}`, { waitUntil: "domcontentloaded" });
  const shapeTrack = page.locator('[data-action="start-edit"]').first();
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
  const labToggle = page.getByText("Learning lab", { exact: true });
  const wallSensors = page.getByText("21 wall sensors", { exact: false });
  if (!(await wallSensors.isVisible())) await labToggle.click();
  await wallSensors.waitFor();
  assert.equal(await page.locator(".lab-rays span").count(), 21);
  assert.equal(await page.locator(".lab-neurons span").count(), 24);
  await page.locator('.lab-rays [title^="Sensor 1 ·"]').waitFor();
  await page.getByRole("button", { name: "Watch a coach" }).click();
  await page.getByText(/Coach \d+ · Coach drives/).waitFor();
  await page.getByRole("button", { name: "Watch a learner" }).click();
  await page.getByText(/Learner \d+/).waitFor();
  await labToggle.click();
  assert.equal(await page.evaluate(() => window.__grid.isRaceReady()), false);
  await page.getByRole("button", { name: "Fast learn" }).click();
  const qualification = page.locator("#result-panel");
  await qualification.getByRole("heading", { name: "Learned driver ready" }).waitFor({ timeout: 180000 });
  assert.equal(await page.evaluate(() => window.__grid.isRaceReady()), true);
  assert.equal(await page.evaluate(() => window.__grid.trainingProgress()), 1);
  assert.equal(await page.locator(".top-bar").evaluate((element) => element.inert), true);
  await qualification.getByRole("button", { name: "Watch learned driver" }).click();
  assert.equal(await getMode(), "watch");
  await page.locator("#btn-race").click();
  assert.equal(await getMode(), "race");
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
  const validatedLap = await page.evaluate(() => window.__grid.getTrainer().bestLapTime);
  assert.ok(validatedLap > 0, "The learned driver must have a recorded lap time");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#home-race").click();
  assert.equal(await getMode(), "race", "Reloading must restore the saved champion");
  assert.equal(await page.evaluate(() => window.__grid.getTrainer().bestLapTime), validatedLap);
  assert.deepEqual(pageErrors, []);
  console.log("OK  Training unlocks the champion and race, and reloads the validated lap");
} finally {
  await browser?.close();
  await server.close();
}
