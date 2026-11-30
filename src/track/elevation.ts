/**
 * Height profiles along lap progress (0..1 → meters of elevation).
 * Visual + car pitch; XZ physics stay flat so AI training stays valid.
 */

export type ElevationProfile = {
  /** Peak height in world units. */
  amplitude: number;
  /** Samples along the lap: height multipliers 0..1 (or beyond for valleys). */
  keys: { at: number; h: number }[];
};

/** Smoothstep interpolate a profile. */
export function heightAt(progress: number, profile: ElevationProfile | null | undefined): number {
  if (!profile || profile.keys.length === 0) return 0;
  const p = ((progress % 1) + 1) % 1;
  const keys = profile.keys;
  let i = 0;
  while (i < keys.length - 1 && keys[i + 1].at < p) i++;
  const a = keys[i];
  const b = keys[(i + 1) % keys.length];
  let tSpan = b.at - a.at;
  if (tSpan <= 0) tSpan += 1;
  let t = p - a.at;
  if (t < 0) t += 1;
  const u = Math.min(1, Math.max(0, t / tSpan));
  const s = u * u * (3 - 2 * u);
  const h0 = a.h;
  const h1 = b.h;
  return (h0 + (h1 - h0) * s) * profile.amplitude;
}

/** Grade (rise/run) estimate for pitch — approx meters per unit progress. */
export function gradeAt(
  progress: number,
  profile: ElevationProfile | null | undefined,
  trackLength: number,
  eps = 0.008,
): number {
  if (!profile || trackLength < 1) return 0;
  const h0 = heightAt(progress - eps, profile);
  const h1 = heightAt(progress + eps, profile);
  const run = eps * 2 * trackLength;
  return (h1 - h0) / Math.max(0.01, run);
}

export const ELEVATION_BY_CIRCUIT: Record<string, ElevationProfile> = {
  monza: {
    amplitude: 4.5,
    keys: [
      { at: 0, h: 0.15 },
      { at: 0.2, h: 0.35 },
      { at: 0.45, h: 0.1 },
      { at: 0.7, h: 0.55 },
      { at: 0.9, h: 0.2 },
    ],
  },
  spa: {
    amplitude: 14,
    keys: [
      { at: 0, h: 0.2 },
      { at: 0.12, h: 0.85 },
      { at: 0.22, h: 1.0 },
      { at: 0.38, h: 0.35 },
      { at: 0.55, h: 0.15 },
      { at: 0.72, h: 0.7 },
      { at: 0.88, h: 0.25 },
    ],
  },
  suzuka: {
    amplitude: 8,
    keys: [
      { at: 0, h: 0.3 },
      { at: 0.18, h: 0.55 },
      { at: 0.4, h: 0.2 },
      { at: 0.58, h: 0.9 },
      { at: 0.75, h: 0.4 },
      { at: 0.92, h: 0.15 },
    ],
  },
  silverstone: {
    amplitude: 5.5,
    keys: [
      { at: 0, h: 0.25 },
      { at: 0.25, h: 0.45 },
      { at: 0.5, h: 0.15 },
      { at: 0.7, h: 0.65 },
      { at: 0.9, h: 0.3 },
    ],
  },
  montreal: {
    amplitude: 3.5,
    keys: [
      { at: 0, h: 0.1 },
      { at: 0.35, h: 0.4 },
      { at: 0.55, h: 0.2 },
      { at: 0.8, h: 0.55 },
    ],
  },
  singapore: {
    amplitude: 4,
    keys: [
      { at: 0, h: 0.2 },
      { at: 0.3, h: 0.5 },
      { at: 0.55, h: 0.15 },
      { at: 0.8, h: 0.6 },
    ],
  },
  austin: {
    amplitude: 10,
    keys: [
      { at: 0, h: 0.15 },
      { at: 0.2, h: 0.95 },
      { at: 0.4, h: 0.45 },
      { at: 0.65, h: 0.2 },
      { at: 0.85, h: 0.55 },
    ],
  },
  interlagos: {
    amplitude: 11,
    keys: [
      { at: 0, h: 0.9 },
      { at: 0.15, h: 0.55 },
      { at: 0.35, h: 0.2 },
      { at: 0.55, h: 0.45 },
      { at: 0.75, h: 0.85 },
      { at: 0.92, h: 1.0 },
    ],
  },
  baku: {
    amplitude: 6,
    keys: [
      { at: 0, h: 0.2 },
      { at: 0.3, h: 0.7 },
      { at: 0.5, h: 0.25 },
      { at: 0.75, h: 0.85 },
      { at: 0.95, h: 0.3 },
    ],
  },
  /** Corkscrew hill circuit */
  corkscrew: {
    amplitude: 16,
    keys: [
      { at: 0, h: 0.1 },
      { at: 0.15, h: 0.4 },
      { at: 0.28, h: 1.0 },
      { at: 0.4, h: 0.55 },
      { at: 0.55, h: 0.2 },
      { at: 0.7, h: 0.75 },
      { at: 0.85, h: 0.35 },
      { at: 0.95, h: 0.15 },
    ],
  },
  /** Figure-8 style ribbon with crest at the cross */
  infinity: {
    amplitude: 9,
    keys: [
      { at: 0, h: 0.3 },
      { at: 0.2, h: 0.55 },
      { at: 0.4, h: 0.15 },
      { at: 0.5, h: 0.95 },
      { at: 0.65, h: 0.25 },
      { at: 0.85, h: 0.6 },
      { at: 0.95, h: 0.35 },
    ],
  },
};

export function elevationForCircuit(id: string): ElevationProfile | null {
  return ELEVATION_BY_CIRCUIT[id] ?? null;
}

/** Procedural rolling hills from a seed (for random / edited tracks). */
export function proceduralElevation(seed: number): ElevationProfile {
  const amp = 6 + (seed % 7);
  const keys: { at: number; h: number }[] = [];
  const n = 6 + (seed % 4);
  for (let i = 0; i < n; i++) {
    const at = i / n;
    const h = 0.15 + 0.85 * Math.abs(Math.sin(seed * 0.17 + i * 1.7));
    keys.push({ at, h });
  }
  return { amplitude: amp, keys };
}
