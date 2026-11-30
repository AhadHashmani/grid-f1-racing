import * as THREE from "three";
import type { Car } from "../car/Car";
import type { FastBrain } from "../sim/FastBrain";
import { DRIVE, senseInputSize } from "../sim/driveParams";
import type { FastTrack } from "../sim/FastTrack";
import type { Track } from "../track/Track";

const input = new Float32Array(senseInputSize());
const out = new Float32Array(3);

function fillSense(
  x: number,
  z: number,
  yaw: number,
  speed: number,
  width: number,
  lateral: number,
  tx: number,
  tz: number,
  progress: number,
  rayFn: (ox: number, oz: number, dx: number, dz: number) => number,
  sampleAhead?: (p: number) => { tx: number; tz: number },
  totalLength = 400,
) {
  const rays = DRIVE.rayCount;
  for (let i = 0; i < rays; i++) {
    const t = i / (rays - 1);
    const rel = DRIVE.raySpread / 2 - DRIVE.raySpread * t;
    const ang = yaw + rel;
    input[i] = rayFn(x, z, Math.sin(ang), Math.cos(ang));
  }
  input[rays] = Math.min(1, speed / DRIVE.maxSpeed);
  input[rays + 1] = Math.max(-1, Math.min(1, lateral / (width * 0.5)));
  input[rays + 2] = Math.sin(yaw) * tx + Math.cos(yaw) * tz;
  if (sampleAhead) {
    const here = sampleAhead(progress);
    const ahead = sampleAhead(progress + 12 / Math.max(totalLength, 1));
    let turn = Math.atan2(ahead.tx, ahead.tz) - Math.atan2(here.tx, here.tz);
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    input[rays + 3] = Math.max(-1, Math.min(1, turn * 1.8));
  } else {
    input[rays + 3] = 0;
  }
  input[rays + 4] = Math.max(-1, Math.min(1, input[0] - input[rays - 1]));
}

export type DriveStyle = {
  /** 0..1 — higher = hotter race pace (more throttle, later braking). */
  aggression?: number;
  /** Wall hits scrub speed but do not DNF the car. */
  keepGoing?: boolean;
};

/** Drive a visual Car with a FastBrain — prefer FastTrack sensing (same as training). */
export function driveWithFastBrain(
  car: Car,
  brain: FastBrain,
  track: Track,
  dt: number,
  fastTrack?: FastTrack | null,
  style: DriveStyle = {},
) {
  const keepGoing = !!style.keepGoing;
  if (!car.alive && !keepGoing) return;
  if (!car.alive && keepGoing) {
    car.alive = true;
    car.setGhost(false);
  }
  const aggression = Math.max(0, Math.min(1, style.aggression ?? 0.35));

  let progress = 0;
  let lateral = 0;
  let front = 1;

  if (fastTrack) {
    const proj = fastTrack.project(car.position.x, car.position.z, car.lastProgress);
    progress = proj.progress;
    lateral = proj.lateral;
    fillSense(
      car.position.x,
      car.position.z,
      car.yaw,
      car.speed,
      fastTrack.width,
      proj.lateral,
      proj.tx,
      proj.tz,
      progress,
      (ox, oz, dx, dz) =>
        fastTrack.raycast(ox, oz, dx, dz, DRIVE.rayRange, car.lastProgress),
      (p) => {
        const s = fastTrack.sampleAtProgress(p);
        return { tx: s.tx, tz: s.tz };
      },
      fastTrack.totalLength,
    );
    if (!proj.onTrack) {
      const clamped = fastTrack.resolveCarWall(
        car.position.x,
        car.position.z,
        car.yaw,
        car.lastProgress,
      );
      car.position.x = clamped.x;
      car.position.z = clamped.z;
      car.syncMesh();
      if (keepGoing) {
        car.speed *= 0.35;
        car.alive = true;
        car.setGhost(false);
      } else {
        car.alive = false;
        car.setGhost(true);
        return;
      }
    }
  } else {
    const origin = car.position;
    const proj = track.project(origin);
    progress = proj.progress;
    lateral = proj.lateral;
    const sample = track.samples[proj.index];
    fillSense(
      origin.x,
      origin.z,
      car.yaw,
      car.speed,
      track.width,
      proj.lateral,
      sample.tangent.x,
      sample.tangent.z,
      progress,
      (ox, oz, dx, dz) =>
        track.raycast(new THREE.Vector3(ox, 0.35, oz), new THREE.Vector3(dx, 0, dz), DRIVE.rayRange),
      (p) => {
        const s = track.sampleAtProgress(p);
        return { tx: s.tangent.x, tz: s.tangent.z };
      },
      track.totalLength,
    );
    if (!proj.onTrack) {
      track.resolveWall(car.position);
      car.syncMesh();
      if (keepGoing) {
        car.speed *= 0.35;
        car.alive = true;
        car.setGhost(false);
      } else {
        car.alive = false;
        car.setGhost(true);
        return;
      }
    }
  }

  const midRay = Math.floor(DRIVE.rayCount / 2);
  brain.think(input, out);
  brain.crashBook.apply(progress, lateral, input[midRay], out);
  front = input[midRay];
  const align = input[DRIVE.rayCount + 2];
  const latN = input[DRIVE.rayCount + 1];
  if (front > 0.55 && Math.abs(latN) < 0.22 && align > 0.55) {
    out[1] *= 0.25;
  }

  // Blend NN with pure-pursuit + soft recenter so race/watch survive custom layouts
  if (fastTrack) {
    const absLat = Math.abs(latN);
    if (absLat > 0.14) {
      const pull = Math.min(0.58, absLat * 0.42);
      const cen = fastTrack.sampleAtProgress(progress);
      car.position.x += (cen.x - car.position.x) * pull * 0.24;
      car.position.z += (cen.z - car.position.z) * pull * 0.24;
    }
    const total = Math.max(fastTrack.totalLength, 1);
    // Aggressive pace: longer look-ahead on open track, later brake points
    const lookMax = 17 + aggression * 6;
    let look = Math.max(6, Math.min(lookMax, 6 + car.speed * (0.42 + aggression * 0.18)));
    if (front < 0.5 - aggression * 0.08) look *= 0.45;
    if (absLat > 0.38) look = Math.min(look, 7);
    const peek = fastTrack.sampleAtProgress(progress + 12 / total);
    const here = fastTrack.sampleAtProgress(progress);
    const turnDot = here.tx * peek.tx + here.tz * peek.tz;
    if (turnDot < 0.8) look = Math.min(look, 8 + aggression * 2);
    const target = fastTrack.sampleAtProgress(progress + look / total);
    const dx = target.x - car.position.x;
    const dz = target.z - car.position.z;
    let err = Math.atan2(dx, dz) - car.yaw;
    while (err > Math.PI) err -= Math.PI * 2;
    while (err < -Math.PI) err += Math.PI * 2;
    let pSteer = err * 1.55 - latN * 0.95;
    if (pSteer > 1) pSteer = 1;
    if (pSteer < -1) pSteer = -1;
    const brakeFront = 0.28 - aggression * 0.06;
    const brakeMid = 0.42 - aggression * 0.08;
    const pBrake =
      front < brakeFront
        ? 0.78 - aggression * 0.12
        : front < brakeMid || Math.abs(err) > 0.75 || turnDot < 0.72
          ? 0.28 - aggression * 0.1
          : 0.02;
    const pThr =
      front < brakeFront
        ? 0.28 + aggression * 0.12
        : Math.abs(err) > 0.75 || turnDot < 0.72
          ? 0.62 + aggression * 0.18
          : Math.abs(err) > 0.35
            ? 0.82 + aggression * 0.12
            : 0.96 + aggression * 0.04;
    // Floor of assist so distilled champions don't pancake on hairpins
    const assist = Math.min(
      0.92,
      0.52 + absLat * 0.42 + (front < 0.4 ? 0.18 : 0) + (turnDot < 0.8 ? 0.1 : 0) + aggression * 0.12,
    );
    out[0] = Math.min(1, out[0] * (1 - assist) + pThr * assist);
    out[1] = out[1] * (1 - assist) + pSteer * assist;
    out[2] = out[2] * (1 - assist) + pBrake * assist;
  }

  // Sub-step + swept wall clamp (CCD-style — same anti-tunnel idea as training)
  const prefer = progress;
  const moveDist = Math.abs(car.speed) * dt + car.acceleration * dt * dt;
  const subSteps = Math.max(1, Math.min(16, Math.ceil(moveDist / DRIVE.wallStep)));
  const sdt = dt / subSteps;
  // Scale wall-approach speed cap with this car's race pace (training cars stay gentle)
  const pace = Math.max(1, car.maxSpeed / DRIVE.maxSpeed);
  const frontCap = (DRIVE.frontMin + front * DRIVE.frontScale) * pace;
  for (let s = 0; s < subSteps; s++) {
    const x0 = car.position.x;
    const z0 = car.position.z;
    car.applyAnalog(out[0], out[1], out[2], sdt);
    if (front < DRIVE.frontSlow) {
      car.speed = Math.min(car.speed, frontCap);
    }
    if (fastTrack) {
      const after = fastTrack.resolveMove(
        x0,
        z0,
        car.position.x,
        car.position.z,
        prefer,
        car.yaw,
      );
      car.position.x = after.x;
      car.position.z = after.z;
      car.syncMesh();
      if (after.hit) {
        car.speed *= after.breach ? (keepGoing ? 0.2 : 0) : 0.25;
        car.lastProgress = after.progress;
        if (after.breach && !keepGoing) {
          car.alive = false;
          car.setGhost(true);
          return;
        }
        car.alive = true;
        car.setGhost(false);
      }
    } else if (track.resolveWall(car.position, car.lastProgress)) {
      car.speed *= 0.25;
      car.syncMesh();
    }
  }
  if (fastTrack) {
    const guided = fastTrack.project(car.position.x, car.position.z, prefer);
    car.lastProgress = guided.progress;
  }
}

/** Sense-only helper for drawing leader rays during training. */
export function senseForDisplay(
  x: number,
  z: number,
  yaw: number,
  speed: number,
  track: Track,
  outDistances: Float32Array,
  fastTrack?: FastTrack | null,
): void {
  const rays = DRIVE.rayCount;
  for (let i = 0; i < rays; i++) {
    const t = i / (rays - 1);
    const rel = DRIVE.raySpread / 2 - DRIVE.raySpread * t;
    const ang = yaw + rel;
    if (fastTrack) {
      outDistances[i] = fastTrack.raycast(
        x,
        z,
        Math.sin(ang),
        Math.cos(ang),
        DRIVE.rayRange,
      );
    } else {
      outDistances[i] = track.raycast(
        new THREE.Vector3(x, 0.35, z),
        new THREE.Vector3(Math.sin(ang), 0, Math.cos(ang)),
        DRIVE.rayRange,
      );
    }
  }
  void speed;
}
