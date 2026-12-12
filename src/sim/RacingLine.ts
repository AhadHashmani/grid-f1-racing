import { heightAt } from "../track/elevation";
import { DRIVE, driveHalf } from "./driveParams";
import type { FastTrack } from "./FastTrack";

export type LineChoice = 0 | 1 | 2 | 3;

/** A lap-time-optimized line: lateral deltas (metres) layered on a preset line, spaced evenly around the lap. */
export type LineSpec = { base: Exclude<LineChoice, 0>; deltas: number[] };

export const LINE_KNOTS = 40;

/** The driver's line reference: a preset choice, optionally refined by an optimized spec. */
export type LineRef = { racingLine: LineChoice; lineSpec: LineSpec | null };
export const NO_LINE: LineRef = { racingLine: 0, lineSpec: null };

type Sample = { x: number; z: number; nx: number; nz: number };
type Relaxed = { samples: Sample[]; offsets: Float64Array; bound: number; choice: Exclude<LineChoice, 0> };
const relaxedCache = new WeakMap<FastTrack, Map<number, Relaxed>>();

/** Smooth F1 apex-to-apex racing line with physical cornering speed and late-braking bounds. */
export class RacingLine {
  private readonly samples: Sample[];
  private readonly offsets: Float64Array;
  private readonly limits: Float64Array;
  private readonly gaps: Float64Array;

  private readonly track: FastTrack;

  constructor(track: FastTrack, choice: Exclude<LineChoice, 0>, spec: LineSpec | null = null) {
    this.track = track;
    const relaxed = RacingLine.relax(track, choice);
    this.samples = relaxed.samples;
    const count = this.samples.length;
    const offsets = Float64Array.from(relaxed.offsets);
    if (spec) {
      const knots = spec.deltas;
      for (let i = 0; i < count; i++) {
        const t = (i / count) * knots.length;
        const k = Math.floor(t);
        const f = t - k;
        const smooth = f * f * (3 - 2 * f);
        const delta = knots[k % knots.length] * (1 - smooth) + knots[(k + 1) % knots.length] * smooth;
        offsets[i] = Math.max(-relaxed.bound, Math.min(relaxed.bound, offsets[i] + delta));
      }
    }
    this.offsets = offsets;
    this.limits = new Float64Array(count);
    this.gaps = new Float64Array(count);
    this.solveSpeeds(choice);
  }

  /** Pull toward the shortest-curvature chord across cross-sections, cached per track and preset. */
  private static relax(track: FastTrack, choice: Exclude<LineChoice, 0>): Relaxed {
    let byChoice = relaxedCache.get(track);
    if (!byChoice) relaxedCache.set(track, (byChoice = new Map()));
    const hit = byChoice.get(choice);
    if (hit) return hit;

    const length = track.totalLength;
    const count = Math.max(120, Math.min(256, Math.round(length / 2.6)));
    const source = track.samples;
    let segment = 0;
    const samples: Sample[] = Array.from({ length: count }, (_, i) => {
      const distance = (i * length) / count;
      while (segment + 1 < source.length && source[segment + 1].distance < distance) segment++;
      const a = source[segment];
      const b = source[(segment + 1) % source.length];
      const fraction =
        (distance - a.distance) / Math.max(0.01, (source[segment + 1]?.distance ?? length) - a.distance);
      const nx = a.nx + (b.nx - a.nx) * fraction;
      const nz = a.nz + (b.nz - a.nz) * fraction;
      const norm = Math.hypot(nx, nz) || 1;
      return { x: a.x + (b.x - a.x) * fraction, z: a.z + (b.z - a.z) * fraction, nx: nx / norm, nz: nz / norm };
    });

    const offsets = new Float64Array(count);
    const legalHalf = Math.max(0, driveHalf(track.width));
    // choice 1 = clean balanced F1 line; choice 2 = wide F1 qualifying line; choice 3 = kerb-kissing apex line.
    // Leave enough wing margin (~0.85m..1.65m) so angled corner entry doesn't clip resolveCarWall.
    const margin = choice === 1 ? Math.max(1.55, legalHalf * 0.22) : choice === 2 ? 1.12 : 0.86;
    const bound = Math.max(0, legalHalf - margin);

    const passes = 220;
    for (let pass = 0; pass < passes; pass++) {
      for (let i = 0; i < count; i++) {
        const prev = (i + count - 1) % count;
        const next = (i + 1) % count;
        const a = samples[prev];
        const b = samples[i];
        const c = samples[next];
        const x = (a.x + a.nx * offsets[prev] + c.x + c.nx * offsets[next]) * 0.5;
        const z = (a.z + a.nz * offsets[prev] + c.z + c.nz * offsets[next]) * 0.5;
        const target = (x - b.x) * b.nx + (z - b.z) * b.nz;
        const blended = offsets[i] * 0.12 + target * 0.88;
        offsets[i] = Math.max(-bound, Math.min(bound, blended));
      }
    }
    const relaxed = { samples, offsets, bound, choice };
    byChoice.set(choice, relaxed);
    return relaxed;
  }

  /** Corner-speed limits from curvature vs. steering grip, then a backward braking envelope. */
  private solveSpeeds(choice: Exclude<LineChoice, 0>) {
    const { samples, offsets, limits, gaps, track } = this;
    const count = samples.length;
    const positions = samples.map(({ x, z, nx, nz }, i) => ({ x: x + nx * offsets[i], z: z + nz * offsets[i] }));
    // Use near-full steering grip (94% on aggressive lines) so the AI carries true F1 cornering pace.
    const usableSteer = choice === 3 ? 0.94 : choice === 2 ? 0.90 : 0.82;
    for (let i = 0; i < count; i++) {
      const a = positions[(i + count - 1) % count];
      const b = positions[i];
      const c = positions[(i + 1) % count];
      const inX = b.x - a.x;
      const inZ = b.z - a.z;
      const outX = c.x - b.x;
      const outZ = c.z - b.z;
      const turn = Math.abs(Math.atan2(inZ * outX - inX * outZ, inX * outX + inZ * outZ));
      const curvature = (turn * 2) / Math.max(0.1, Math.hypot(inX, inZ) + Math.hypot(outX, outZ));
      // Solve curvature * speed <= available yaw rate in FastTrainer.integrate.
      const slope = curvature - (usableSteer * DRIVE.rotSpeed * DRIVE.steerSpeed) / DRIVE.maxSpeed;
      const limit = (usableSteer * DRIVE.rotSpeed * DRIVE.steerBase) / Math.max(0.001, slope);
      limits[i] = Math.max(7.2, Math.min(DRIVE.maxSpeed, limit));
      gaps[i] = Math.hypot(outX, outZ);
    }
    // Backward braking envelope using real car braking capacity (~23 m/s^2 + road grade).
    const baseDecel = choice === 3 ? 24.0 : choice === 2 ? 21.5 : 17.0;
    for (let i = count * 2 - 1; i >= 0; i--) {
      const index = i % count;
      const next = (index + 1) % count;
      const gap = gaps[index];
      let slopeAccel = 0;
      if (track.elevation) {
        const h0 = heightAt(index / count, track.elevation);
        const h1 = heightAt(((index + 1) % count) / count, track.elevation);
        slopeAccel = Math.max(-2.2, Math.min(2.2, (-3.6 * (h1 - h0)) / Math.max(0.5, gap)));
      }
      // Uphill helps slow down (-slopeAccel > 0); downhill reduces braking (-slopeAccel < 0).
      const decel = Math.max(12, baseDecel - slopeAccel);
      limits[index] = Math.min(limits[index], Math.sqrt(limits[next] ** 2 + 2 * decel * gap));
    }
  }

  /**
   * Analytic lap-time estimate (seconds): the speed envelope also bounded by forward acceleration.
   * Cheap enough to score thousands of candidate lines without running the car.
   */
  estimatedLapTime(): number {
    const { limits, gaps } = this;
    const count = limits.length;
    const speeds = Float64Array.from(limits);
    const accel = DRIVE.accel * 0.62;
    for (let i = 0; i < count * 2; i++) {
      const index = i % count;
      const next = (index + 1) % count;
      speeds[next] = Math.min(speeds[next], Math.sqrt(speeds[index] ** 2 + 2 * accel * gaps[index]));
    }
    let time = 0;
    for (let i = 0; i < count; i++) {
      const next = (i + 1) % count;
      time += gaps[i] / Math.max(1, (speeds[i] + speeds[next]) * 0.5);
    }
    return time;
  }

  sample(progress: number) {
    const count = this.samples.length;
    const scaled = ((progress % 1 + 1) % 1) * count;
    const index = Math.floor(scaled);
    const next = (index + 1) % count;
    const f = scaled - index;
    const a = this.samples[index];
    const b = this.samples[next];
    const offsetA = this.offsets[index];
    const offsetB = this.offsets[next];
    const ax = a.x + a.nx * offsetA;
    const az = a.z + a.nz * offsetA;
    return {
      x: ax + (b.x + b.nx * offsetB - ax) * f,
      z: az + (b.z + b.nz * offsetB - az) * f,
      offset: offsetA + (offsetB - offsetA) * f,
      speed: this.limits[index] + (this.limits[next] - this.limits[index]) * f,
    };
  }
}
