import assert from "node:assert/strict";
import test from "node:test";
import { ChaseCamera } from "../src/camera/ChaseCamera.ts";
import Jolt from "jolt-physics";
import { JoltDebris } from "../src/fx/JoltDebris.ts";
import { roadPose, settleRoadPose } from "../src/car/RoadPose.ts";
import { Car } from "../src/car/Car.ts";
import { Race, decideRace } from "../src/sim/Race.ts";
import { Trainer } from "../src/ai/Trainer.ts";
import { FastBrain } from "../src/sim/FastBrain.ts";
import { FastTrack } from "../src/sim/FastTrack.ts";
import { FAST_INPUTS, FastTrainer, POLICY_STEP_SECONDS } from "../src/sim/FastTrainer.ts";
import { BRAIN_HIDDEN, steerAuthority } from "../src/sim/driveParams.ts";
import { CURATED_CIRCUITS } from "../src/track/curatedTracks.ts";
import { elevationForCircuit, fitElevationToLength } from "../src/track/elevation.ts";
import { TRACK_WIDTH } from "../src/track/defaultTrack.ts";

const monza = CURATED_CIRCUITS.find((circuit) => circuit.id === "monza");
const track = new FastTrack(monza.points, TRACK_WIDTH);

function constantDriver(throttleBias, steerBias, brakeBias) {
  const brain = new FastBrain(FAST_INPUTS, BRAIN_HIDDEN);
  brain.w1.fill(0);
  brain.b1.fill(0);
  brain.w2.fill(0);
  brain.b2.set([throttleBias, steerBias, brakeBias]);
  return brain;
}

function complete(lap) {
  while (!lap.done) lap.step();
  return lap.lapTime;
}

test("the policy's throttle, steering and brake reach the replay car", () => {
  const trainer = new FastTrainer(track);
  const driving = trainer.startPolicyLap(constantDriver(4, 0.6, -4));
  const braking = trainer.startPolicyLap(constantDriver(-4, -0.6, 4));
  driving.step();
  braking.step();
  assert.ok(driving.state.speed > braking.state.speed);
  assert.ok(driving.state.lastSteer > 0 && braking.state.lastSteer < 0);
  assert.ok(driving.state.lastThrottle > braking.state.lastThrottle);
  assert.ok(driving.state.lastBrake < braking.state.lastBrake);
});

test("a generation ending without a lap leaves the learned driver locked", () => {
  for (const headless of [false, true]) {
    const trainer = new FastTrainer(track, 32, 1);
    trainer.startFresh();
    if (headless) trainer.runGeneration();
    else assert.equal(trainer.liveStep().generationDone, true);
    assert.equal(trainer.champion, null);
    assert.equal(trainer.championLapTime, null);
    assert.ok(trainer.trainingProgress() < 1);
  }
});

test("Monza seed 42 qualifies a frozen policy and restores its exact replay", (t) => {
  const storage = new Map();
  t.mock.method(Math, "random", seededRandom(42));
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
  });
  t.after(() => {
    if (previousStorage) Object.defineProperty(globalThis, "localStorage", previousStorage);
    else delete globalThis.localStorage;
  });

  const trainer = new Trainer();
  trainer.startForCurrentTrack(monza.points, TRACK_WIDTH, "monza");
  // A four-car teaching cohort exercises qualification without timing CI on a full swarm.
  trainer.fast.population = 4;
  trainer.fast.resetPopulation();
  let qualified = false;
  for (let i = 0; i < 1000 && trainer.generation <= 8 && !qualified; i++) {
    qualified = trainer.liveStep(24).justValidated;
  }
  assert.ok(qualified, "the visible training path should validate a model");
  const time = trainer.bestLapTime;
  assert.ok(time > 20);
  assert.equal(trainer.trainingProgress(), 1);
  const weights = trainer.champion.toJSON();
  const replay = trainer.fast.startPolicyLap(trainer.champion);
  assert.equal(complete(replay), time);
  assert.equal(replay.state.crashed, false);
  assert.equal(replay.state.framesAlive * POLICY_STEP_SECONDS, time);
  assert.deepEqual(replay.state.brain.toJSON(), weights, "weights stay frozen throughout evaluation");

  const race = new Race(track, trainer.champion, () => ({ throttle: 1, steer: 0, brake: 0 }));
  while (!race.result && race.player.state.wallContacts === 0) race.step();
  assert.ok(race.player.state.wallContacts > 0, "the manual driver touched the wall");
  assert.equal(race.player.state.alive, true, "wall contact scrubs speed and keeps the race playable");
  assert.ok(race.player.state.lastContact?.strength > 0, "effects get an actual contact location and impact strength");
  while (!race.result) race.step();
  assert.equal(race.result, "rival", "an opponent can end the race by crossing the finish line");
  assert.equal(race.rival.lapTime, time, "race and qualification use the same lap ticks");
  assert.equal(race.rival.crossingTime, replay.crossingTime);
  assert.deepEqual(race.rival.state.brain.toJSON(), weights);
  assert.deepEqual(
    [race.rival.state.x, race.rival.state.z, race.rival.state.yaw],
    [replay.state.x, replay.state.z, replay.state.yaw],
  );

  // Feed real pedal and steering commands through the player's own lane and integrator.
  const manualReference = trainer.fast.startPolicyLap(trainer.champion, -1.6);
  const practiceRace = new Race(track, constantDriver(-4, 0, 4), () => {
    const authority = steerAuthority(manualReference.state.speed);
    manualReference.step();
    const { lastThrottle, lastSteer, lastBrake } = manualReference.state;
    return { throttle: lastThrottle, steer: lastSteer / authority, brake: lastBrake };
  });
  while (!practiceRace.result) practiceRace.step();
  assert.equal(practiceRace.result, "player");
  assert.equal(practiceRace.player.lapTime, manualReference.lapTime);
  assert.ok(practiceRace.player.lapTime > 0, "player winner crosses the real finish line");

  const restored = new Trainer();
  restored.setTrackHash("spa");
  assert.equal(restored.hasSavedChampion(), false);
  assert.equal(restored.loadChampionBrain(), null);
  restored.setTrackHash("monza");
  assert.equal(restored.hasSavedChampion(), true);
  assert.ok(restored.loadChampionBrain());
  assert.equal(restored.bestLapTime, time);
  assert.deepEqual(restored.champion.toJSON(), weights);
  assert.equal(complete(new FastTrainer(track).startPolicyLap(restored.champion)), time);
  restored.startForCurrentTrack(monza.points, TRACK_WIDTH, "monza");
  assert.equal(restored.trainingProgress(), 1);

  const [key] = storage.keys();
  storage.set(key, '{"lapTime":30,"generation":1}');
  const malformed = new Trainer();
  malformed.setTrackHash("monza");
  assert.equal(malformed.hasSavedChampion(), false);
  assert.equal(malformed.loadChampionBrain(), null);
  t.diagnostic(`Seed 42, Monza, center rolling start, one clean lap in ${time.toFixed(2)} simulated seconds`);
});

test("practice keeps a wall correction through a retry before accepting a clean model", (t) => {
  t.mock.method(Math, "random", seededRandom(42));
  const trainer = new FastTrainer(track, 16);
  trainer.startObservation();
  const session = trainer.observation;
  const saved = trainer.agents.map((agent) => agent.brain);
  assert.equal(trainer.champion, null);
  assert.equal(session.crashCount, 0);
  for (let tick = 0; tick < 4800 && !trainer.observationDone; tick++) trainer.liveStep();
  assert.ok(trainer.observationDone);
  assert.ok(session.elapsed >= session.lapWindow, "qualification alone cannot end live practice");
  assert.ok(session.elapsed <= 3 * session.lapWindow, "practice has a hard three-lap limit");
  assert.ok(session.drivers.every((driver) => driver.cleanLaps <= 3));
  assert.ok(session.cleanLaps > 0);
  const recovering = session.drivers.find((driver) => driver.crashes > 0 && driver.attempts > 1 && driver.lessons > 0);
  assert.ok(recovering, "a real crash was learned from and retried");
  assert.equal(trainer.agents[recovering.id - 1].brain, saved[recovering.id - 1]);
  assert.equal(session.crashCount, session.drivers.reduce((sum, driver) => sum + driver.crashes, 0));
  const fastest = trainer.startPolicyLap(trainer.champion);
  assert.equal(complete(fastest), trainer.championLapTime);
  assert.equal(fastest.state.wallContacts, 0);
  assert.ok(trainer.paceTrials >= 16 && trainer.paceCleanTrials > 0);
  assert.ok(fastest.crossingTime < trainer.paceBaseline - 1, "timed Monza model improves by at least one second");
  assert.ok(trainer.champion.racingLine > 0, "the replay includes the selected racing line");
  const reloaded = FastBrain.fromJSON(JSON.parse(JSON.stringify(trainer.champion.toJSON())));
  assert.deepEqual(reloaded.toJSON(), trainer.champion.toJSON());
  assert.equal(complete(new FastTrainer(track).startPolicyLap(reloaded)), trainer.championLapTime);

  const oldTrainer = new FastTrainer(track);
  assert.ok(oldTrainer.trainUntilLap(4).success);
  const previousBot = oldTrainer.startPolicyLap(oldTrainer.champion, -1.6);
  const race = new Race(track, reloaded, () => {
    const authority = steerAuthority(previousBot.state.speed);
    previousBot.step();
    const { lastThrottle, lastSteer, lastBrake } = previousBot.state;
    return { throttle: lastThrottle, steer: lastSteer / authority, brake: lastBrake };
  });
  assert.equal(race.player.state.speed, race.rival.state.speed, "both cars start at the same speed");
  assert.equal(race.player.state.progress, race.rival.state.progress, "both cars start on the same line across the track");
  while (!race.result) race.step();
  assert.equal(race.result, "rival", "the new clean policy beats the old policy in the player’s car");
  assert.equal(race.rival.crossingTime, fastest.crossingTime);

  // Play back the champion’s exact controls through the manual entry point from the same pose.
  const original = trainer.startPolicyLap(reloaded);
  const manual = trainer.startManualLap(() => {
    const authority = steerAuthority(original.state.speed);
    original.step();
    const { lastThrottle, lastSteer, lastBrake } = original.state;
    return { throttle: lastThrottle, steer: lastSteer / authority, brake: lastBrake };
  }, 0);
  complete(manual);
  assert.equal(manual.crossingTime, original.crossingTime);
  assert.deepEqual([manual.state.x, manual.state.z, manual.state.speed],
    [original.state.x, original.state.z, original.state.speed]);
  t.diagnostic(`Monza crossing ${trainer.paceBaseline.toFixed(2)} s before timed search, ${fastest.crossingTime.toFixed(2)} s after`);
});

test("race results use the crossing order, including finishes in the same tick", () => {
  const awaiting = { crossingTime: null, done: false };
  const dnf = { crossingTime: null, done: true };
  const crossing = (crossingTime) => ({ crossingTime, done: true });
  assert.equal(decideRace(crossing(24.001), crossing(24.008)), "player");
  assert.equal(decideRace(crossing(24.008), crossing(24.001)), "rival");
  assert.equal(decideRace(crossing(24.001), crossing(24.001)), "tie");
  assert.equal(decideRace(crossing(24.001), awaiting), "player");
  assert.equal(decideRace(dnf, awaiting), null);
  assert.equal(decideRace(dnf, dnf), "no-finish");
});

test("chase camera stays on the car centerline through turns, ramps and impacts", () => {
  for (const aspect of [1.8, 0.46]) {
    const controller = new ChaseCamera(aspect);
    const car = new Car();
    car.speed = 18;
    controller.update(car, 1 / 60);
    for (const [yaw, pitch, height] of [[0.9, 0.4, 4], [-2.6, -0.4, 3], [Math.PI, 0.2, 0]]) {
      car.yaw = yaw;
      car.pitch = pitch;
      car.position.set(4, height, -8);
      controller.addShake(0.6);
      controller.update(car, 1 / 60);
      const camera = controller.camera.position;
      const x = camera.x - car.position.x;
      const z = camera.z - car.position.z;
      assert.ok(Math.abs(x * Math.cos(yaw) - z * Math.sin(yaw)) < 1e-9);
      assert.ok(x * Math.sin(yaw) + z * Math.cos(yaw) < -8);
      assert.ok(camera.y > car.position.y + 2.5);
    }
  }
});

test("axle contact follows the ramp in the car's heading", () => {
  const ramp = (x) => x * 0.18;
  const uphill = roadPose(3, 0, Math.PI / 2, ramp);
  const downhill = roadPose(3, 0, -Math.PI / 2, ramp);
  const crossing = roadPose(3, 0, 0, ramp);
  assert.ok(Math.abs(uphill.y - 0.54) < 1e-9);
  assert.ok(Math.abs(uphill.pitch - Math.atan(0.18)) < 1e-9);
  assert.ok(Math.abs(uphill.pitch + downhill.pitch) < 1e-9);
  assert.ok(Math.abs(crossing.pitch) < 1e-9);
  const car = new Car();
  car.yaw = Math.PI / 2;
  car.pitch = uphill.pitch;
  car.syncMeshFast();
  const direction = car.mesh.getWorldDirection(car.position.clone());
  assert.ok(direction.y > 0.15);
  assert.ok(Math.abs(direction.z) < 1e-9);
});

test("the chase lens and its sight line clear a crest behind a descending car", () => {
  const camera = new ChaseCamera(1.8);
  const car = new Car();
  car.speed = 24;
  car.yaw = Math.PI / 2;
  car.position.set(0, 5, 0);
  camera.update(car, 1 / 60);
  const floor = (x) => Math.abs(x + 7) < 4 ? 10 : 5;
  camera.update(car, 1 / 60, floor);
  const lens = camera.camera.position;
  assert.ok(lens.y >= floor(lens.x) + 1.7);
  assert.ok(car.position.y + 1.1 + (lens.y - car.position.y - 1.1) * 0.75 > floor(lens.x * 0.75));
  assert.ok(Math.abs(lens.z) < 1e-9);
});

test("crest rendering and slope forces stay continuous across the road samples", () => {
  const circuit = CURATED_CIRCUITS.find(({ id }) => id === "corkscrew");
  const planar = new FastTrack(circuit.points, TRACK_WIDTH);
  const profile = fitElevationToLength(elevationForCircuit(circuit.id), planar.totalLength);
  const hills = new FastTrack(circuit.points, TRACK_WIDTH, profile);
  let previous = null;
  let descents = 0;
  for (const [i, start] of hills.samples.entries()) {
    const end = hills.samples[(i + 1) % hills.samples.length];
    for (let step = 0; step < 6; step++) {
      const t = step / 6;
      const x = start.x + (end.x - start.x) * t;
      const z = start.z + (end.z - start.z) * t;
      const yaw = Math.atan2(end.x - start.x, end.z - start.z);
      const hint = start.distance / hills.totalLength;
      const pose = roadPose(x, z, yaw, (px, pz) => hills.surfaceHeight(px, pz, hint));
      if (previous) assert.ok(Math.abs(pose.y - previous.y) < 0.45, "no vertical bump at a sample seam");
      previous = pose;
      if (pose.pitch < -0.12) {
        const down = hills.elevationAcceleration(x, z, yaw, hint);
        const up = hills.elevationAcceleration(x, z, yaw + Math.PI, hint);
        assert.ok(down > 0 && up < 0);
        descents++;
      }
    }
  }
  assert.ok(descents > 100);
});

test("Jolt collision debris moves and releases every temporary body", async () => {
  const debris = new JoltDebris(await Jolt());
  try {
    for (let burst = 0; burst < 3; burst++) {
      debris.burst({ x: burst * 18, y: 2, z: 0, nx: 1, nz: 0, strength: 0.9, pitch: 0.12, yaw: 0 });
      const piece = debris.group.children[0];
      const start = piece.position.clone();
      for (let i = 0; i < 22; i++) debris.update(1 / 60);
      assert.ok(piece.position.distanceTo(start) > 0.3);
      for (let i = 0; i < 96; i++) debris.update(1 / 60);
      assert.equal(debris.group.children.length, 0);
    }
  } finally {
    debris.dispose();
  }
});

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

test("chase clears a narrow crest between the old quarter-point samples", () => {
  const camera = new ChaseCamera(1.8);
  const car = new Car();
  const crest = (x, z) => Math.abs(z + 3.1) < 0.42 ? 2.8 : 0;
  camera.update(car, 1 / 60, crest);
  const lens = camera.camera.position;
  const heightOverCrest = 1.1 + (lens.y - 1.1) * 3.1 / -lens.z;
  assert.ok(heightOverCrest > 2.8);
});

test("chase follows the car through the hills on every preset circuit", () => {
  for (const circuit of CURATED_CIRCUITS) {
    const flat = new FastTrack(circuit.points, TRACK_WIDTH);
    const road = new FastTrack(circuit.points, TRACK_WIDTH,
      fitElevationToLength(elevationForCircuit(circuit.id), flat.totalLength));
    for (const aspect of [0.55, 1.8]) {
      const camera = new ChaseCamera(aspect);
      const car = new Car();
      car.speed = 24;
      let previous = null;
      for (const [i, start] of road.samples.entries()) {
        const end = road.samples[(i + 1) % road.samples.length];
        const segmentLength = Math.hypot(end.x - start.x, end.z - start.z);
        const count = Math.ceil(segmentLength / 0.4);
        for (let step = 0; step < count; step++) {
          const f = step / count;
          const progress = (start.distance + segmentLength * f) / road.totalLength;
          const x = start.x + (end.x - start.x) * f;
          const z = start.z + (end.z - start.z) * f;
          car.yaw = Math.atan2(start.tx + (end.tx - start.tx) * f, start.tz + (end.tz - start.tz) * f);
          const dt = segmentLength / count / car.speed;
          const target = roadPose(x, z, car.yaw, (px, pz) => road.roadHeight(px, pz, progress));
          target.pitch = Math.atan(road.roadGradeAt(x, z, car.yaw, progress));
          const pose = settleRoadPose(car.position.y, car.pitch, target, previous ? dt : 0);
          car.position.set(x, pose.y, z);
          car.pitch = pose.pitch;
          assert.ok(Math.abs(car.pitch) < 0.34, `${circuit.name} chassis pitch exceeds the hill grade`);
          const floor = (px, pz) => road.cameraFloor(px, pz, progress);
          camera.update(car, dt, floor);
          const lens = camera.camera.position;
          assert.ok(lens.y >= floor(lens.x, lens.z) + 1.69, circuit.name);
          assert.ok(Math.abs((lens.x - x) * Math.cos(car.yaw) - (lens.z - z) * Math.sin(car.yaw)) < 1e-7, circuit.name);
          if (previous) {
            assert.ok(Math.abs(pose.y - previous.body) < 0.3, `${circuit.name} body height jumps at ${progress}: ${previous.body} to ${pose.y}`);
            assert.ok(Math.abs(lens.y - previous.lens) < 0.85, `${circuit.name} camera height jumps at ${progress}: ${previous.lens} to ${lens.y}`);
          }
          previous = { body: pose.y, lens: lens.y };
        }
      }
    }
  }
});

test("two cars crossing the painted line in one tick keep distinct times", () => {
  const simulation = new FastTrainer(track);
  const finish = track.samples[0];
  const startingProgress = track.samples.at(-1).distance / track.totalLength;
  const finishInOneTick = (distance) => {
    const lap = simulation.startManualLap(() => ({ throttle: 0, steer: 0, brake: 0 }), 0);
    Object.assign(lap.state, {
      x: finish.x - finish.tx * distance, z: finish.z - finish.tz * distance,
      yaw: Math.atan2(finish.tx, finish.tz), speed: 20, progress: startingProgress,
      checkpoint: simulation.checkpoints.length,
    });
    lap.step();
    assert.ok(lap.crossingTime > 0 && lap.crossingTime < POLICY_STEP_SECONDS);
    return lap;
  };
  const ahead = finishInOneTick(0.09);
  const behind = finishInOneTick(0.28);
  assert.equal(ahead.lapTime, behind.lapTime);
  assert.equal(decideRace(behind, ahead), "rival");
  assert.equal(decideRace(ahead, behind), "player");
});

test("an unqualified session stops at the three-lap time limit", () => {
  const simulation = new FastTrainer(track, 4);
  simulation.startObservation();
  const session = simulation.observation;
  session.elapsed = session.timeLimit - POLICY_STEP_SECONDS * 0.5;
  simulation.liveStep();
  assert.equal(session.elapsed, session.timeLimit);
  assert.equal(simulation.observationDone, true);
  assert.equal(simulation.champion, null);
  simulation.liveStep();
  assert.equal(session.elapsed, session.timeLimit);
});

test("Suzuka hill height remains continuous across the road and during steering", () => {
  const circuit = CURATED_CIRCUITS.find(({ id }) => id === "suzuka");
  const flat = new FastTrack(circuit.points, TRACK_WIDTH);
  const road = new FastTrack(circuit.points, TRACK_WIDTH,
    fitElevationToLength(elevationForCircuit(circuit.id), flat.totalLength));
  for (const lateral of [-6.5, 0, 6.5]) {
    const camera = new ChaseCamera(1.8);
    const car = new Car();
    car.speed = 23;
    let previous = null;
    for (const [i, start] of road.samples.entries()) {
      const end = road.samples[(i + 1) % road.samples.length];
      const length = Math.hypot(end.x - start.x, end.z - start.z);
      const steps = Math.ceil(length / 0.3);
      for (let step = 0; step < steps; step++) {
        const f = step / steps;
        const progress = (start.distance + length * f) / road.totalLength;
        const x = start.x + (end.x - start.x) * f + lateral * (start.nx + (end.nx - start.nx) * f);
        const z = start.z + (end.z - start.z) * f + lateral * (start.nz + (end.nz - start.nz) * f);
        const hint = road.project(x, z, progress).progress;
        const y = road.roadHeight(x, z, hint);
        car.position.set(x, y, z);
        car.yaw = Math.atan2(start.tx + (end.tx - start.tx) * f, start.tz + (end.tz - start.tz) * f) +
          0.48 * Math.sin(progress * Math.PI * 16);
        car.pitch = Math.atan(road.roadGradeAt(x, z, car.yaw, hint));
        camera.update(car, length / steps / car.speed, (px, pz) => road.cameraFloor(px, pz, hint));
        const lens = camera.camera.position.y;
        if (previous) {
          assert.ok(Math.abs(y - previous.y) < 0.18, `body height jump at ${progress}, lateral ${lateral}`);
          assert.ok(Math.abs(lens - previous.lens) < 0.3, `camera height jump at ${progress}, lateral ${lateral}`);
        }
        previous = { y, lens };
      }
    }
  }
});

test("Suzuka's trained champion beats a 22.738 s benchmark without touching a wall", (t) => {
  const circuit = CURATED_CIRCUITS.find(({ id }) => id === "suzuka");
  const flat = new FastTrack(circuit.points, TRACK_WIDTH);
  const road = new FastTrack(circuit.points, TRACK_WIDTH,
    fitElevationToLength(elevationForCircuit(circuit.id), flat.totalLength));
  t.mock.method(Math, "random", seededRandom(circuit.seed));
  const trainer = new FastTrainer(road);
  trainer.startObservation();
  while (!trainer.observationDone) trainer.liveStep();
  assert.ok(trainer.champion);
  const replay = trainer.startPolicyLap(FastBrain.fromJSON(trainer.champion.toJSON()));
  complete(replay);
  assert.equal(replay.state.wallContacts, 0);
  assert.equal(replay.crossingTime, trainer.bestCrossingTime);
  assert.ok(replay.crossingTime < 22.738);
  t.diagnostic(`Suzuka recorded ${replay.crossingTime.toFixed(3)} s against the 22.738 s benchmark`);
});
