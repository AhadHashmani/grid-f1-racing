import { gradeAt, heightAt, type ElevationProfile } from "../track/elevation";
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

/** Return the third barycentric weight when the point lies inside the triangle. */
function triangleWeight(x: number, z: number, ax: number, az: number, bx: number, bz: number, cx: number, cz: number) {
  const abX = bx - ax;
  const abZ = bz - az;
  const acX = cx - ax;
  const acZ = cz - az;
  const det = abX * acZ - abZ * acX;
  if (Math.abs(det) < 1e-8) return null;
  const u = ((x - ax) * acZ - (z - az) * acX) / det;
  const v = (abX * (z - az) - abZ * (x - ax)) / det;
  return u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6 ? v : null;
}

/** Lightweight track geometry for fast headless / in-game AI evaluation. */
export class FastTrack {
  controlPoints: ControlPoint[];
  width: number;
  samples: Sample[] = [];
  totalLength = 0;
  readonly elevation: ElevationProfile | null;
  // Flat typed-array mirrors for zero-allocation hot queries
  private sx = new Float64Array(0);
  private sz = new Float64Array(0);
  private stx = new Float64Array(0);
  private stz = new Float64Array(0);
  private snx = new Float64Array(0);
  private snz = new Float64Array(0);
  private sdist = new Float64Array(0);
  private sampleProgress = new Float64Array(0);
  private readonly progressIndex = new Uint16Array(2048);
  private grid = new Map<number, Int32Array>();
  private cell = 8;

  constructor(controlPoints: ControlPoint[], width = 12, elevation: ElevationProfile | null = null) {
    this.controlPoints = controlPoints.map((p) => ({ ...p }));
    this.width = width;
    this.elevation = elevation;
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

    const lenTotal = raw.length;
    this.samples = new Array(lenTotal);
    this.sx = new Float64Array(lenTotal);
    this.sz = new Float64Array(lenTotal);
    this.stx = new Float64Array(lenTotal);
    this.stz = new Float64Array(lenTotal);
    this.snx = new Float64Array(lenTotal);
    this.snz = new Float64Array(lenTotal);
    this.sdist = new Float64Array(lenTotal);

    let dist = 0;
    for (let i = 0; i < lenTotal; i++) {
      const curr = raw[i];
      const next = raw[(i + 1) % lenTotal];
      const prev = raw[(i - 1 + lenTotal) % lenTotal];
      let tx = next.x - prev.x;
      let tz = next.z - prev.z;
      const len = Math.hypot(tx, tz) || 1;
      tx /= len;
      tz /= len;
      const nx = -tz;
      const nz = tx;
      this.sx[i] = curr.x;
      this.sz[i] = curr.z;
      this.stx[i] = tx;
      this.stz[i] = tz;
      this.snx[i] = nx;
      this.snz[i] = nz;
      this.sdist[i] = dist;
      this.samples[i] = {
        x: curr.x,
        z: curr.z,
        tx,
        tz,
        nx,
        nz,
        distance: dist,
      };
      dist += Math.hypot(next.x - curr.x, next.z - curr.z);
    }
    this.totalLength = dist;
    this.sampleProgress = this.sdist.map((distance) => distance / Math.max(dist, 1));
    // Spline samples have uniform parameter steps, but vary widely in arc length.
    let sample = 0;
    for (let bin = 0; bin < this.progressIndex.length; bin++) {
      const progress = bin / this.progressIndex.length;
      while (sample + 1 < lenTotal && this.sampleProgress[sample + 1] <= progress) sample++;
      this.progressIndex[bin] = sample;
    }
  }

  private cellKey(cx: number, cz: number): number {
    return (cx + 1024) * 4096 + (cz + 1024);
  }

  private buildGrid() {
    const temp = new Map<number, number[]>();
    for (let i = 0; i < this.sx.length; i++) {
      const cx = Math.floor(this.sx[i] / this.cell);
      const cz = Math.floor(this.sz[i] / this.cell);
      const k = this.cellKey(cx, cz);
      const bucket = temp.get(k);
      if (bucket) bucket.push(i);
      else temp.set(k, [i]);
    }
    this.grid.clear();
    for (const [k, arr] of temp) {
      this.grid.set(k, Int32Array.from(arr));
    }
  }

  /** Fast zero-allocation nearest sample index. */
  private projectIndex(x: number, z: number, preferProgress?: number): number {
    let best = 0;
    let bestScore = Infinity;
    const n = this.sx.length;
    const sx = this.sx;
    const sz = this.sz;
    const progress = this.sampleProgress;

    if (preferProgress != null && n > 8) {
      const wrappedP = ((preferProgress % 1) + 1) % 1;
      const center = this.progressIndex[Math.floor(wrappedP * this.progressIndex.length)];
      const radius = Math.max(14, Math.floor(n * 0.1));
      let i = (center - radius + n) % n;
      for (let k = -radius; k <= radius; k++) {
        const dx = sx[i] - x;
        const dz = sz[i] - z;
        const p = progress[i];
        let dp = Math.abs(p - preferProgress);
        if (dp > 0.5) dp = 1 - dp;
        const d = dx * dx + dz * dz + dp * dp * 400;
        if (d < bestScore) {
          bestScore = d;
          best = i;
        }
        if (++i === n) i = 0;
      }
      // If close to the local ribbon, return without touching the spatial grid
      if (bestScore <= this.width * this.width * 1.1) {
        return best;
      }
    }

    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    let any = false;
    for (let dxCell = -1; dxCell <= 1; dxCell++) {
      for (let dzCell = -1; dzCell <= 1; dzCell++) {
        const bucket = this.grid.get(this.cellKey(cx + dxCell, cz + dzCell));
        if (!bucket) continue;
        any = true;
        for (let b = 0; b < bucket.length; b++) {
          const i = bucket[b];
          const dx = sx[i] - x;
          const dz = sz[i] - z;
          let d = dx * dx + dz * dz;
          if (preferProgress != null) {
            const p = progress[i];
            let dp = Math.abs(p - preferProgress);
            if (dp > 0.5) dp = 1 - dp;
            d += dp * dp * 400;
          }
          if (d < bestScore) {
            bestScore = d;
            best = i;
          }
        }
      }
    }

    if (!any) {
      for (let i = 0; i < n; i++) {
        const dx = sx[i] - x;
        const dz = sz[i] - z;
        let d = dx * dx + dz * dz;
        if (preferProgress != null) {
          const p = progress[i];
          let dp = Math.abs(p - preferProgress);
          if (dp > 0.5) dp = 1 - dp;
          d += dp * dp * 400;
        }
        if (d < bestScore) {
          bestScore = d;
          best = i;
        }
      }
    }
    return best;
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
    const total = Math.max(this.totalLength, 1);
    const best = this.projectIndex(x, z, preferProgress);
    const lateral = (x - this.sx[best]) * this.snx[best] + (z - this.sz[best]) * this.snz[best];
    return {
      progress: this.sdist[best] / total,
      index: best,
      lateral,
      onTrack: Math.abs(lateral) <= driveHalf(this.width),
      tx: this.stx[best],
      tz: this.stz[best],
    };
  }

  /** Closest point on the road ribbon, between samples rather than at a sample. */
  surfaceAt(x: number, z: number, preferProgress?: number) {
    const index = this.projectIndex(x, z, preferProgress);
    const total = Math.max(this.totalLength, 1);
    const count = this.sx.length;
    let distance = this.sdist[index];
    let separation = Infinity;
    for (let offset = -2; offset <= 1; offset++) {
      const i = (index + offset + count) % count;
      const next = (i + 1) % count;
      const dx = this.sx[next] - this.sx[i];
      const dz = this.sz[next] - this.sz[i];
      const fromX = x - this.sx[i];
      const fromZ = z - this.sz[i];
      const fraction = Math.max(0, Math.min(1, (fromX * dx + fromZ * dz) / (dx * dx + dz * dz || 1)));
      const gap = (fromX - dx * fraction) ** 2 + (fromZ - dz * fraction) ** 2;
      if (gap >= separation) continue;
      separation = gap;
      distance = this.sdist[i] + ((this.sdist[i + 1] ?? total) - this.sdist[i]) * fraction;
    }
    return { progress: (distance / total) % 1, distance: Math.sqrt(separation) };
  }

  surfaceProgress(x: number, z: number, preferProgress: number): number {
    return this.surfaceAt(x, z, preferProgress).progress;
  }

  surfaceHeight(x: number, z: number, preferProgress?: number): number {
    return heightAt(this.surfaceAt(x, z, preferProgress).progress, this.elevation);
  }

  /** Height on the same triangles as the rendered road, even at the inside of a bend. */
  roadHeight(x: number, z: number, progress: number): number {
    if (!this.elevation) return 0;
    const center = this.projectIndex(x, z, progress);
    const n = this.samples.length;
    const half = this.width * 0.5;
    let height: number | null = null;
    let bestGap = Infinity;
    for (let offset = -3; offset <= 3; offset++) {
      const i = (center + offset + n) % n;
      const next = (i + 1) % n;
      const leftX = this.sx[i] + this.snx[i] * half;
      const leftZ = this.sz[i] + this.snz[i] * half;
      const rightX = this.sx[i] - this.snx[i] * half;
      const rightZ = this.sz[i] - this.snz[i] * half;
      const nextLeftX = this.sx[next] + this.snx[next] * half;
      const nextLeftZ = this.sz[next] + this.snz[next] * half;
      const nextRightX = this.sx[next] - this.snx[next] * half;
      const nextRightZ = this.sz[next] - this.snz[next] * half;
      const towardNext = triangleWeight(x, z, leftX, leftZ, rightX, rightZ, nextLeftX, nextLeftZ);
      const towardStart = towardNext === null
        ? triangleWeight(x, z, nextRightX, nextRightZ, nextLeftX, nextLeftZ, rightX, rightZ)
        : null;
      const fraction = towardNext ?? (towardStart === null ? null : 1 - towardStart);
      if (fraction === null) continue;
      const start = this.sampleProgress[i];
      const end = next === 0 ? 1 : this.sampleProgress[next];
      const gap = Math.abs(start + (end - start) * fraction - progress);
      const wrappedGap = Math.min(gap, 1 - gap);
      if (wrappedGap >= bestGap) continue;
      bestGap = wrappedGap;
      const y1 = heightAt(start, this.elevation);
      const y2 = heightAt(end, this.elevation);
      height = y1 + (y2 - y1) * fraction;
    }
    return height ?? this.surfaceHeight(x, z, progress);
  }

  /** Highest surface that can occlude a camera over the road or either shoulder. */
  cameraFloor(x: number, z: number, preferProgress: number): number {
    const local = this.surfaceAt(x, z, preferProgress);
    const nearest = this.surfaceAt(x, z);
    const half = this.width * 0.5;
    const shoulder = half + DRIVE.wallDepth + 0.55;
    const floor = (surface: typeof local) => {
      const edge = Math.max(0, Math.min(1, (shoulder + 2.8 - surface.distance) / 2.8));
      const wall = Math.max(0, Math.min(1, (surface.distance - half + 0.6) / 0.6));
      return edge * edge * (3 - 2 * edge) * (heightAt(surface.progress, this.elevation) + 0.05 + 0.9 * wall);
    };
    return Math.max(0, floor(local), floor(nearest));
  }

  roadGradeAt(x: number, z: number, yaw: number, progress: number): number {
    if (!this.elevation) return 0;
    const surface = this.surfaceProgress(x, z, progress);
    const tangent = this.sampleAtProgress(surface);
    const heading = Math.sin(yaw) * tangent.tx + Math.cos(yaw) * tangent.tz;
    const grade = gradeAt(surface, this.elevation, this.totalLength, 3 / this.totalLength);
    return grade * heading;
  }

  elevationAcceleration(x: number, z: number, yaw: number, progress: number): number {
    return -3.6 * this.roadGradeAt(x, z, yaw, progress);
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
    const total = Math.max(this.totalLength, 1);
    const idx = this.projectIndex(x, z, preferProgress);
    const lateral = (x - this.sx[idx]) * this.snx[idx] + (z - this.sz[idx]) * this.snz[idx];
    const progress = this.sdist[idx] / total;
    const tx = this.stx[idx];
    const tz = this.stz[idx];
    const limit = driveHalf(this.width);
    const face = wallFace(this.width);
    const absLat = Math.abs(lateral);
    if (absLat <= limit) {
      return { x, z, progress, lateral, hit: false, breach: false, tx, tz };
    }
    const lat = Math.sign(lateral) * limit;
    return {
      x: this.sx[idx] + this.snx[idx] * lat,
      z: this.sz[idx] + this.snz[idx] * lat,
      progress,
      lateral,
      hit: true,
      breach: absLat >= face,
      tx,
      tz,
    };
  }

  /**
   * Full oriented car footprint wall clamp (center + front/rear wing corners)
   * so nose cones and wings never visibly pierce through barriers.
   */
  resolveCarWall(
    x: number,
    z: number,
    yaw: number,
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
    const res = this.resolveWall(x, z, preferProgress);
    let cx = res.x;
    let cz = res.z;
    let hit = res.hit;
    let breach = res.breach;
    let progress = res.progress;
    let lateral = res.lateral;
    let tx = res.tx;
    let tz = res.tz;

    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const total = Math.max(this.totalLength, 1);
    const face = wallFace(this.width);
    const cornerLimit = face - DRIVE.wallMargin;
    const hw = DRIVE.carWingHalf;
    const nose = DRIVE.carNose;
    const tail = -DRIVE.carTail;

    // Check 4 wing corners in world space; push center inward if any corner clips wall face
    for (let pass = 0; pass < 2; pass++) {
      let pushed = false;
      for (let c = 0; c < 4; c++) {
        const lx = c % 2 === 0 ? -hw : hw;
        const lz = c < 2 ? nose : tail;
        const px = cx + cosY * lx + sinY * lz;
        const pz = cz - sinY * lx + cosY * lz;
        const idx = this.projectIndex(px, pz, progress);
        const lat = (px - this.sx[idx]) * this.snx[idx] + (pz - this.sz[idx]) * this.snz[idx];
        const absLat = Math.abs(lat);
        if (absLat > cornerLimit) {
          const over = absLat - cornerLimit;
          const sign = lat >= 0 ? 1 : -1;
          cx -= this.snx[idx] * sign * over;
          cz -= this.snz[idx] * sign * over;
          hit = true;
          if (absLat >= face) breach = true;
          pushed = true;
        }
      }
      if (!pushed) break;
    }

    if (hit) {
      const idx = this.projectIndex(cx, cz, progress);
      lateral = (cx - this.sx[idx]) * this.snx[idx] + (cz - this.sz[idx]) * this.snz[idx];
      // Ensure center also stays inside driveHalf
      const limit = driveHalf(this.width);
      if (Math.abs(lateral) > limit) {
        const lat = Math.sign(lateral) * limit;
        cx = this.sx[idx] + this.snx[idx] * lat;
        cz = this.sz[idx] + this.snz[idx] * lat;
      }
      progress = this.sdist[idx] / total;
      tx = this.stx[idx];
      tz = this.stz[idx];
    }

    return { x: cx, z: cz, progress, lateral, hit, breach, tx, tz };
  }

  /**
   * Swept move (CCD): sample the segment, binary-refine first impact, then
   * clamp the oriented car footprint so nose/wings cannot pierce barriers.
   */
  resolveMove(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    preferProgress?: number,
    yaw?: number,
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

    let best = firstHit
      ? (() => {
          let refined = firstHit!;
          let lastSafe = last;
          for (let k = 0; k < 4; k++) {
            const mid = (lo + hi) * 0.5;
            const x = x0 + (x1 - x0) * mid;
            const z = z0 + (z1 - z0) * mid;
            const hit = this.resolveWall(x, z, preferProgress ?? lastSafe.progress);
            if (hit.hit) {
              refined = hit;
              hi = mid;
            } else {
              lastSafe = hit;
              lo = mid;
            }
          }
          return refined;
        })()
      : last;

    if (yaw != null) {
      const car = this.resolveCarWall(best.x, best.z, yaw, preferProgress ?? best.progress);
      return {
        x: car.x,
        z: car.z,
        progress: car.progress,
        lateral: car.lateral,
        hit: best.hit || car.hit,
        breach: best.breach || car.breach,
        tx: car.tx,
        tz: car.tz,
      };
    }
    return best;
  }

  /**
   * Ray hits the asphalt/wall face (not a soft outer margin).
   * Coarse-to-fine stepping with flat arrays is ~40x faster and 5x more precise.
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
    const step = 0.84;
    const start = 0.45;
    const total = Math.max(this.totalLength, 1);
    let hint = preferProgress;
    let prevD = start;

    for (let d = start; d <= maxDist; d += step) {
      const px = x + dx * d;
      const pz = z + dz * d;
      const idx = this.projectIndex(px, pz, hint);
      hint = this.sdist[idx] / total;
      const lat = (px - this.sx[idx]) * this.snx[idx] + (pz - this.sz[idx]) * this.snz[idx];
      if (Math.abs(lat) >= face) {
        // Binary refine between prevD and d for sharp wall edge distance
        let lo = prevD;
        let hi = d;
        for (let r = 0; r < 4; r++) {
          const mid = (lo + hi) * 0.5;
          const mx = x + dx * mid;
          const mz = z + dz * mid;
          const midIdx = this.projectIndex(mx, mz, hint);
          const mLat =
            (mx - this.sx[midIdx]) * this.snx[midIdx] + (mz - this.sz[midIdx]) * this.snz[midIdx];
          if (Math.abs(mLat) >= face) hi = mid;
          else lo = mid;
        }
        return Math.max(0, (hi - start) / (maxDist - start));
      }
      prevD = d;
    }
    return 1;
  }

  sampleAtProgress(progress: number) {
    const target = ((progress % 1) + 1) % 1;
    const dist = target * this.totalLength;
    const sdist = this.sdist;
    const n = sdist.length;
    if (n === 0) return this.samples[0];
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sdist[mid] < dist) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0 && Math.abs(sdist[lo - 1] - dist) < Math.abs(sdist[lo] - dist)) {
      return this.samples[lo - 1];
    }
    return this.samples[lo];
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
