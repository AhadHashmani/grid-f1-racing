import { DRIVE } from "./driveParams";
import type { FastTrack } from "./FastTrack";

export const RACING_LINE_NAMES = ["Centre", "Balanced", "Wide", "Tight", "Apex", "Flow"] as const;
export type LineChoice = 0 | 1 | 2 | 3 | 4 | 5;

/** Smooth shortcuts through the track's cross sections, with room for the complete car body. */
export class RacingLine {
  private readonly samples: { x: number; z: number; nx: number; nz: number }[];
  private readonly offsets: Float64Array;
  private readonly limits: Float64Array;

  constructor(track: FastTrack, choice: Exclude<LineChoice, 0>) {
    const length = track.totalLength;
    const count = Math.max(64, Math.min(192, Math.round(length / 4)));
    const source = track.samples;
    let segment = 0;
    this.samples = Array.from({ length: count }, (_, i) => {
      const distance = i * length / count;
      while (segment + 1 < source.length && source[segment + 1].distance < distance) segment++;
      const a = source[segment];
      const b = source[(segment + 1) % source.length];
      const fraction = (distance - a.distance) / Math.max(0.01, (source[segment + 1]?.distance ?? length) - a.distance);
      const nx = a.nx + (b.nx - a.nx) * fraction;
      const nz = a.nz + (b.nz - a.nz) * fraction;
      const norm = Math.hypot(nx, nz) || 1;
      return { x: a.x + (b.x - a.x) * fraction, z: a.z + (b.z - a.z) * fraction, nx: nx / norm, nz: nz / norm };
    });

    const offsets = new Float64Array(count);
    const widthUse = [0, 0.57, 0.85, 0.26, 1.12, 1.12][choice];
    const bound = Math.max(0, (track.width * 0.5 - DRIVE.carHalf - 1.35) * widthUse);
    // Pull the line toward the chord between neighbours. The clamp keeps every point in its own cross section.
    for (let pass = 0; pass < 112; pass++) {
      for (let i = 0; i < count; i++) {
        const prev = (i + count - 1) % count;
        const next = (i + 1) % count;
        const a = this.samples[prev];
        const b = this.samples[i];
        const c = this.samples[next];
        const sumX = a.x + a.nx * offsets[prev] + c.x + c.nx * offsets[next];
        const sumZ = a.z + a.nz * offsets[prev] + c.z + c.nz * offsets[next];
        let x = sumX * 0.5;
        let z = sumZ * 0.5;
        if (choice === 5) {
          // Reduce curvature change with two more samples beyond the immediate chord.
          const before = (i + count - 2) % count;
          const after = (i + 2) % count;
          const u = this.samples[before];
          const v = this.samples[after];
          x = (3.8 * sumX - 0.8 * (u.x + u.nx * offsets[before] + v.x + v.nx * offsets[after])) / 6;
          z = (3.8 * sumZ - 0.8 * (u.z + u.nz * offsets[before] + v.z + v.nz * offsets[after])) / 6;
        }
        offsets[i] = Math.max(-bound, Math.min(bound, (x - b.x) * b.nx + (z - b.z) * b.nz));
      }
    }
    this.offsets = offsets;
    this.limits = new Float64Array(count);
    const positions = this.samples.map(({ x, z, nx, nz }, i) => ({ x: x + nx * offsets[i], z: z + nz * offsets[i] }));
    const usableSteer = [0, 0.66, 0.79, 0.61, 0.84, 0.84][choice];
    for (let i = 0; i < count; i++) {
      const a = positions[(i + count - 1) % count];
      const b = positions[i];
      const c = positions[(i + 1) % count];
      const inX = b.x - a.x;
      const inZ = b.z - a.z;
      const outX = c.x - b.x;
      const outZ = c.z - b.z;
      const turn = Math.abs(Math.atan2(inZ * outX - inX * outZ, inX * outX + inZ * outZ));
      const curvature = turn * 2 / Math.max(0.1, Math.hypot(inX, inZ) + Math.hypot(outX, outZ));
      // Solve curvature * speed <= available yaw rate in the driving integrator.
      const slope = curvature - usableSteer * DRIVE.rotSpeed * DRIVE.steerSpeed / DRIVE.maxSpeed;
      const limit = usableSteer * DRIVE.rotSpeed * DRIVE.steerBase / Math.max(0.001, slope);
      this.limits[i] = Math.max(7, Math.min(DRIVE.maxSpeed, limit));
    }
    for (let i = count * 2 - 1; i >= 0; i--) {
      const index = i % count;
      const next = (index + 1) % count;
      const gap = Math.hypot(positions[next].x - positions[index].x, positions[next].z - positions[index].z);
      this.limits[index] = Math.min(this.limits[index], Math.sqrt(this.limits[next] ** 2 + 2 * 9 * gap));
    }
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
