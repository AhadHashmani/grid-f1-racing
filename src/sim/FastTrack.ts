import { DRIVE, driveHalf, wallFace } from "./driveParams";

export type ControlPoint = { x: number; z: number };

export type Sample = {
  x: number;
  z: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  distance: number;
};

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

/** Lightweight track geometry for fast headless / in-game AI evaluation. */
export class FastTrack {
  controlPoints: ControlPoint[];
  width: number;
  samples: Sample[] = [];
  totalLength = 0;
  private grid = new Map<string, number[]>();
  private cell = 8;

  constructor(controlPoints: ControlPoint[], width = 12) {
    this.controlPoints = controlPoints.map((p) => ({ ...p }));
    this.width = width;
    this.rebuild();
  }

  rebuild() {
    this.buildSamples();
    this.buildGrid();
  }

  private pointAt(i: number, t: number): { x: number; z: number } {
    const n = this.controlPoints.length;
    const p0 = this.controlPoints[(i - 1 + n) % n];
    const p1 = this.controlPoints[i % n];
    const p2 = this.controlPoints[(i + 1) % n];
    const p3 = this.controlPoints[(i + 2) % n];
    return {
      x: catmull(p0.x, p1.x, p2.x, p3.x, t),
      z: catmull(p0.z, p1.z, p2.z, p3.z, t),
    };
  }

  private buildSamples() {
    const raw: { x: number; z: number }[] = [];
    const n = this.controlPoints.length;
    const steps = Math.max(12, Math.floor(400 / n));
    for (let i = 0; i < n; i++) {
      for (let s = 0; s < steps; s++) raw.push(this.pointAt(i, s / steps));
    }

    this.samples = [];
    let dist = 0;
    for (let i = 0; i < raw.length; i++) {
      const curr = raw[i];
      const next = raw[(i + 1) % raw.length];
      const prev = raw[(i - 1 + raw.length) % raw.length];
      let tx = next.x - prev.x;
      let tz = next.z - prev.z;
      const len = Math.hypot(tx, tz) || 1;
      tx /= len;
      tz /= len;
      this.samples.push({
        x: curr.x,
        z: curr.z,
        tx,
        tz,
        nx: -tz,
        nz: tx,
        distance: dist,
      });
      dist += Math.hypot(next.x - curr.x, next.z - curr.z);
    }
    this.totalLength = dist;
  }

  private key(x: number, z: number): string {
    return `${Math.floor(x / this.cell)}:${Math.floor(z / this.cell)}`;
  }

  private buildGrid() {
    this.grid.clear();
    for (let i = 0; i < this.samples.length; i++) {
      const s = this.samples[i];
      const k = this.key(s.x, s.z);
      const bucket = this.grid.get(k);
      if (bucket) bucket.push(i);
      else this.grid.set(k, [i]);
    }
  }

  private candidateIndices(x: number, z: number): number[] {
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    const out: number[] = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const bucket = this.grid.get(`${cx + dx}:${cz + dz}`);
        if (bucket) out.push(...bucket);
      }
    }
    return out.length ? out : this.samples.map((_, i) => i);
  }

  project(
    x: number,
    z: number,
    preferProgress?: number,
  ): {
    progress: number;
    index: number;
    lateral: number;
    onTrack: boolean;
    tx: number;
    tz: number;
  } {
    let best = 0;
    let bestScore = Infinity;
    const total = Math.max(this.totalLength, 1);
    const n = this.samples.length;

    // When we know lap progress, ONLY search a local ribbon window.
    // Soft bias alone still snaps to parallel segments on folded maps.
    let idxs: number[];
    if (preferProgress != null && n > 8) {
      const center = Math.floor((((preferProgress % 1) + 1) % 1) * n) % n;
      const radius = Math.max(12, Math.floor(n * 0.08));
      idxs = [];
      for (let k = -radius; k <= radius; k++) {
        idxs.push((center + k + n * 4) % n);
      }
      // Always include spatial neighbors as a fallback near S/F
      for (const i of this.candidateIndices(x, z)) {
        const p = this.samples[i].distance / total;
        let dp = Math.abs(p - preferProgress);
        if (dp > 0.5) dp = 1 - dp;
        if (dp < 0.14) idxs.push(i);
      }
    } else {
      idxs = this.candidateIndices(x, z);
    }

    for (const i of idxs) {
      const s = this.samples[i];
      let d = (s.x - x) * (s.x - x) + (s.z - z) * (s.z - z);
      if (preferProgress != null) {
        const p = s.distance / total;
        let dp = Math.abs(p - preferProgress);
        if (dp > 0.5) dp = 1 - dp;
        d += dp * dp * 400;
      }
      if (d < bestScore) {
        bestScore = d;
        best = i;
      }
    }
    const s = this.samples[best];
    const lateral = (x - s.x) * s.nx + (z - s.z) * s.nz;
    return {
      progress: s.distance / total,
      index: best,
      lateral,
      onTrack: Math.abs(lateral) <= driveHalf(this.width),
      tx: s.tx,
      tz: s.tz,
    };
  }

  /**
   * Clamp to the driveable limit. hit=true when outside car clearance;
   * breach=true when past the asphalt face (true wall phase — race kills on this).
   */
  resolveWall(
    x: number,
    z: number,
    preferProgress?: number,
  ): {
    x: number;
    z: number;
    progress: number;
    lateral: number;
    hit: boolean;
    breach: boolean;
    tx: number;
    tz: number;
  } {
    const proj = this.project(x, z, preferProgress);
    const limit = driveHalf(this.width);
    const face = wallFace(this.width);
    const absLat = Math.abs(proj.lateral);
    if (absLat <= limit) {
      return {
        x,
        z,
        progress: proj.progress,
        lateral: proj.lateral,
        hit: false,
        breach: false,
        tx: proj.tx,
        tz: proj.tz,
      };
    }
    const s = this.samples[proj.index];
    const lat = Math.sign(proj.lateral) * limit;
    return {
      x: s.x + s.nx * lat,
      z: s.z + s.nz * lat,
      progress: proj.progress,
      lateral: proj.lateral,
      hit: true,
      breach: absLat >= face,
      tx: proj.tx,
      tz: proj.tz,
    };
  }

  /**
   * Swept move (continuous collision): walk the segment, then binary-refine
   * the first impact so fast cars cannot tunnel between discrete steps.
   * Research: substeps + CCD — keep per-sample travel < wall thickness.
   */
  resolveMove(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    preferProgress?: number,
  ): {
    x: number;
    z: number;
    progress: number;
    lateral: number;
    hit: boolean;
    breach: boolean;
    tx: number;
    tz: number;
  } {
    const samples = DRIVE.sweepSamples;
    let last = this.resolveWall(x0, z0, preferProgress);
    let lo = 0;
    let hi = 1;
    let firstHit: ReturnType<FastTrack["resolveWall"]> | null = null;
    for (let i = 1; i <= samples; i++) {
      const t = i / samples;
      const x = x0 + (x1 - x0) * t;
      const z = z0 + (z1 - z0) * t;
      const hit = this.resolveWall(x, z, preferProgress ?? last.progress);
      if (hit.hit) {
        firstHit = hit;
        hi = t;
        lo = (i - 1) / samples;
        break;
      }
      last = hit;
      lo = t;
    }
    if (!firstHit) return last;

    // Binary refine time-of-impact so we clamp at the wall face, not deep inside
    let best = firstHit;
    for (let k = 0; k < 4; k++) {
      const mid = (lo + hi) * 0.5;
      const x = x0 + (x1 - x0) * mid;
      const z = z0 + (z1 - z0) * mid;
      const hit = this.resolveWall(x, z, preferProgress ?? last.progress);
      if (hit.hit) {
        best = hit;
        hi = mid;
      } else {
        last = hit;
        lo = mid;
      }
    }
    return best;
  }

  /**
   * Ray hits the asphalt/wall face (not a soft outer margin).
   * preferProgress keeps folded custom maps from snapping to the wrong ribbon.
   */
  raycast(
    x: number,
    z: number,
    dx: number,
    dz: number,
    maxDist = DRIVE.rayRange,
    preferProgress?: number,
  ): number {
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    const face = wallFace(this.width);
    const step = DRIVE.rayStep;
    const start = 0.45;
    let hint = preferProgress;
    for (let d = start; d <= maxDist; d += step) {
      const px = x + dx * d;
      const pz = z + dz * d;
      const proj = this.project(px, pz, hint);
      hint = proj.progress;
      if (Math.abs(proj.lateral) >= face) {
        return Math.max(0, (d - start) / (maxDist - start));
      }
    }
    return 1;
  }

  sampleAtProgress(progress: number) {
    const target = ((progress % 1) + 1) % 1;
    const dist = target * this.totalLength;
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < this.samples.length; i++) {
      const d = Math.abs(this.samples[i].distance - dist);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return this.samples[best];
  }

  /**
   * Detect S/F wrap when preferProgress bias would otherwise stick near 1.0
   * on folded start/finish geometry.
   */
  crossedFinish(prevProgress: number, nextProgress: number): boolean {
    if (prevProgress > 0.78 && nextProgress < 0.22) return true;
    // Large backward jump under progress guidance = wrapped past S/F
    let dp = nextProgress - prevProgress;
    if (dp < -0.55) return true;
    return false;
  }

  /** Lane = lateral offset; along = sample index offset so the swarm fans out. */
  getSpawn(lane = 0, along = 0) {
    const idx = Math.min(
      this.samples.length - 1,
      Math.max(0, 3 + along),
    );
    const s = this.samples[idx];
    const maxL = this.width * 0.25;
    const lateral = Math.max(-maxL, Math.min(maxL, lane * 1.5));
    return {
      x: s.x + s.nx * lateral,
      z: s.z + s.nz * lateral,
      yaw: Math.atan2(s.tx, s.tz),
      progress: s.distance / Math.max(this.totalLength, 1),
    };
  }

  hash(): string {
    return this.controlPoints.map((p) => `${p.x.toFixed(1)},${p.z.toFixed(1)}`).join("|");
  }
}

export const TRACKS: Record<string, ControlPoint[]> = {
  oval: [
    { x: 0, z: -48 },
    { x: 28, z: -52 },
    { x: 52, z: -36 },
    { x: 58, z: -8 },
    { x: 46, z: 18 },
    { x: 22, z: 34 },
    { x: -4, z: 46 },
    { x: -30, z: 42 },
    { x: -50, z: 24 },
    { x: -56, z: -4 },
    { x: -42, z: -28 },
    { x: -18, z: -44 },
  ],
  tight: [
    { x: 0, z: -40 },
    { x: 22, z: -44 },
    { x: 40, z: -28 },
    { x: 36, z: -6 },
    { x: 48, z: 14 },
    { x: 28, z: 30 },
    { x: 4, z: 38 },
    { x: -20, z: 34 },
    { x: -38, z: 18 },
    { x: -44, z: -4 },
    { x: -30, z: -22 },
    { x: -10, z: -36 },
  ],
  chicane: [
    { x: 0, z: -50 },
    { x: 30, z: -48 },
    { x: 50, z: -30 },
    { x: 42, z: -8 },
    { x: 55, z: 10 },
    { x: 35, z: 18 },
    { x: 45, z: 32 },
    { x: 20, z: 42 },
    { x: -10, z: 44 },
    { x: -35, z: 30 },
    { x: -50, z: 8 },
    { x: -45, z: -18 },
    { x: -25, z: -38 },
  ],
  spaghetti: [
    { x: 0, z: -45 },
    { x: 25, z: -50 },
    { x: 45, z: -35 },
    { x: 50, z: -10 },
    { x: 30, z: 5 },
    { x: 48, z: 22 },
    { x: 25, z: 38 },
    { x: 0, z: 30 },
    { x: -20, z: 42 },
    { x: -42, z: 28 },
    { x: -50, z: 0 },
    { x: -35, z: -20 },
    { x: -45, z: -38 },
    { x: -15, z: -42 },
  ],
};
