/** Seeded layout stress test using the same policy replay as the app. */
import assert from "node:assert/strict";
import { FastTrack } from "../src/sim/FastTrack.ts";
import { FastTrainer } from "../src/sim/FastTrainer.ts";
import { driveHalf } from "../src/sim/driveParams.ts";
import { DEFAULT_CONTROL_POINTS, TRACK_WIDTH, generateRandomTrack } from "../src/track/defaultTrack.ts";
import { isCleanLayout, sanitizeControlPoints } from "../src/track/layoutSanitize.ts";

const HAND = [
  {
    name: "hairpin-oval",
    pts: [
      { x: 0, z: -50 },
      { x: 40, z: -55 },
      { x: 55, z: -20 },
      { x: 40, z: 10 },
      { x: 55, z: 40 },
      { x: 10, z: 55 },
      { x: -40, z: 45 },
      { x: -55, z: 10 },
      { x: -40, z: -20 },
      { x: -50, z: -45 },
    ],
  },
  {
    name: "tight-s",
    pts: [
      { x: 0, z: -45 },
      { x: 30, z: -50 },
      { x: 45, z: -15 },
      { x: 15, z: 5 },
      { x: 40, z: 30 },
      { x: 5, z: 50 },
      { x: -35, z: 35 },
      { x: -20, z: 5 },
      { x: -45, z: -25 },
      { x: -25, z: -50 },
    ],
  },
  {
    name: "crazy-fold",
    pts: [
      { x: 0, z: -40 },
      { x: 35, z: -55 },
      { x: 55, z: -20 },
      { x: 25, z: 5 },
      { x: 50, z: 30 },
      { x: 10, z: 50 },
      { x: -25, z: 40 },
      { x: -45, z: 10 },
      { x: -20, z: -5 },
      { x: -55, z: -25 },
      { x: -30, z: -50 },
    ],
  },
];

function wallCheck(track, trainer, ticks = 200) {
  const limit = driveHalf(track.width);
  let worst = 0;
  for (let i = 0; i < ticks; i++) {
    trainer.liveStep(1 / 48);
    for (const agent of trainer.agents) {
      const progress = track.project(agent.x, agent.z, agent.progress);
      worst = Math.max(worst, Math.abs(progress.lateral) - limit);
    }
  }
  return worst;
}

function evalLayout(name, points) {
  const clean = isCleanLayout(points, TRACK_WIDTH) ? points : sanitizeControlPoints(points, TRACK_WIDTH);
  assert.ok(isCleanLayout(clean, TRACK_WIDTH), `${name} is safe to train on`);
  const track = new FastTrack(clean, TRACK_WIDTH);
  const trainer = new FastTrainer(track, 28, 3200);
  const result = trainer.trainUntilLap(6);
  let lapTime = null;
  if (trainer.champion) {
    const replay = trainer.startPolicyLap(trainer.champion);
    while (!replay.done) replay.step();
    lapTime = replay.lapTime;
    assert.ok(lapTime !== null, `${name} champion replays its qualifying lap`);
    assert.equal(lapTime, trainer.championLapTime, `${name} reproduces its saved lap time`);
  }
  const wallOver = wallCheck(track, trainer);
  console.log(JSON.stringify({ name, qualified: result.success, generations: result.generations, lapTime, wallOver }));
  assert.ok(wallOver < 0.08, `${name} exceeds its wall tolerance by ${wallOver.toFixed(4)} m`);
  return result.success;
}

// Give evolutionary operations the same random stream on every run of this standalone probe.
let randomSeed = 683903;
Math.random = () => {
  randomSeed = (Math.imul(randomSeed, 1664525) + 1013904223) >>> 0;
  return randomSeed / 2 ** 32;
};
const layouts = [
  { name: "default", pts: DEFAULT_CONTROL_POINTS },
  ...HAND,
  ...Array.from({ length: 8 }, (_, index) => ({ name: `random-${index}`, pts: generateRandomTrack(3500 + index) })),
];
const qualified = layouts.map(({ name, pts }) => evalLayout(name, pts)).filter(Boolean).length;
console.log(`Qualified drivers ${qualified}/${layouts.length}`);
assert.ok(qualified >= layouts.length - 2, "at least ten layouts produce a qualified driver");
