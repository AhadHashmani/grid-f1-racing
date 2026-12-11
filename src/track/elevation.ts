/**
 * Height profiles along lap progress (0..1 → meters).
 * Keys are packed tight so climbs read as ramps, not gentle rolls.
 */

export type ElevationProfile = {
  amplitude: number;
  keys: { at: number; h: number }[];
};

/** Keep the authored hills and cap the steepest tangent on short layouts. */
export function fitElevationToLength(profile: ElevationProfile | null, length: number): ElevationProfile | null {
  if (!profile || length <= 0) return profile;
  let maxRise = 0;
  profile.keys.forEach((key, i) => {
    const next = profile.keys[(i + 1) % profile.keys.length];
    const span = (next.at - key.at + 1) % 1;
    if (span > 0) maxRise = Math.max(maxRise, Math.abs(next.h - key.h) * 1.875 / (length * span));
  });
  return { ...profile, amplitude: Math.min(profile.amplitude, 0.34 / Math.max(1e-9, maxRise)) };
}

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
  // Slightly sharper than smoothstep so ramps feel intentional
  const s = u * u * u * (u * (u * 6 - 15) + 10);
  return (a.h + (b.h - a.h) * s) * profile.amplitude;
}

export function gradeAt(
  progress: number,
  profile: ElevationProfile | null | undefined,
  trackLength: number,
  eps = 0.006,
): number {
  if (!profile || trackLength < 1) return 0;
  const h0 = heightAt(progress - eps, profile);
  const h1 = heightAt(progress + eps, profile);
  const run = eps * 2 * trackLength;
  return (h1 - h0) / Math.max(0.01, run);
}

/** Steep climb / plateau / drop patterns so hills read in chase cam. */
export const ELEVATION_BY_CIRCUIT: Record<string, ElevationProfile> = {
  monza: {
    amplitude: 18,
    keys: [
      { at: 0, h: 0.05 },
      { at: 0.12, h: 0.1 },
      { at: 0.2, h: 0.85 },
      { at: 0.28, h: 0.9 },
      { at: 0.36, h: 0.15 },
      { at: 0.55, h: 0.2 },
      { at: 0.65, h: 0.7 },
      { at: 0.74, h: 0.75 },
      { at: 0.85, h: 0.2 },
      { at: 0.95, h: 0.1 },
    ],
  },
  spa: {
    amplitude: 36,
    keys: [
      { at: 0, h: 0.15 },
      { at: 0.08, h: 0.2 },
      { at: 0.16, h: 1.0 },
      { at: 0.24, h: 1.0 },
      { at: 0.32, h: 0.35 },
      { at: 0.45, h: 0.1 },
      { at: 0.58, h: 0.15 },
      { at: 0.68, h: 0.8 },
      { at: 0.78, h: 0.85 },
      { at: 0.9, h: 0.25 },
    ],
  },
  suzuka: {
    amplitude: 24,
    keys: [
      { at: 0, h: 0.2 },
      { at: 0.14, h: 0.25 },
      { at: 0.22, h: 0.9 },
      { at: 0.3, h: 0.35 },
      { at: 0.48, h: 0.15 },
      { at: 0.55, h: 0.2 },
      { at: 0.62, h: 1.0 },
      { at: 0.7, h: 0.95 },
      { at: 0.8, h: 0.3 },
      { at: 0.92, h: 0.15 },
    ],
  },
  silverstone: {
    amplitude: 16,
    keys: [
      { at: 0, h: 0.15 },
      { at: 0.18, h: 0.2 },
      { at: 0.26, h: 0.75 },
      { at: 0.34, h: 0.8 },
      { at: 0.42, h: 0.2 },
      { at: 0.62, h: 0.15 },
      { at: 0.72, h: 0.7 },
      { at: 0.82, h: 0.25 },
    ],
  },
  montreal: {
    amplitude: 14,
    keys: [
      { at: 0, h: 0.1 },
      { at: 0.25, h: 0.15 },
      { at: 0.32, h: 0.85 },
      { at: 0.4, h: 0.9 },
      { at: 0.5, h: 0.2 },
      { at: 0.72, h: 0.15 },
      { at: 0.8, h: 0.7 },
      { at: 0.9, h: 0.25 },
    ],
  },
  singapore: {
    amplitude: 12,
    keys: [
      { at: 0, h: 0.15 },
      { at: 0.22, h: 0.2 },
      { at: 0.3, h: 0.8 },
      { at: 0.4, h: 0.25 },
      { at: 0.7, h: 0.15 },
      { at: 0.78, h: 0.75 },
      { at: 0.88, h: 0.2 },
    ],
  },
  austin: {
    amplitude: 32,
    keys: [
      { at: 0, h: 0.05 },
      { at: 0.1, h: 0.1 },
      { at: 0.18, h: 1.0 },
      { at: 0.28, h: 0.95 },
      { at: 0.38, h: 0.35 },
      { at: 0.55, h: 0.15 },
      { at: 0.72, h: 0.2 },
      { at: 0.8, h: 0.65 },
      { at: 0.92, h: 0.2 },
    ],
  },
  interlagos: {
    amplitude: 30,
    keys: [
      { at: 0, h: 0.95 },
      { at: 0.1, h: 0.9 },
      { at: 0.2, h: 0.25 },
      { at: 0.35, h: 0.1 },
      { at: 0.5, h: 0.2 },
      { at: 0.58, h: 0.75 },
      { at: 0.7, h: 0.85 },
      { at: 0.82, h: 1.0 },
      { at: 0.95, h: 0.95 },
    ],
  },
  baku: {
    amplitude: 18,
    keys: [
      { at: 0, h: 0.15 },
      { at: 0.25, h: 0.2 },
      { at: 0.32, h: 0.85 },
      { at: 0.42, h: 0.25 },
      { at: 0.7, h: 0.15 },
      { at: 0.78, h: 0.9 },
      { at: 0.9, h: 0.25 },
    ],
  },
  corkscrew: {
    amplitude: 42,
    keys: [
      { at: 0, h: 0.05 },
      { at: 0.1, h: 0.15 },
      { at: 0.18, h: 0.55 },
      { at: 0.24, h: 1.0 },
      { at: 0.32, h: 0.95 },
      { at: 0.4, h: 0.35 },
      { at: 0.52, h: 0.1 },
      { at: 0.62, h: 0.2 },
      { at: 0.7, h: 0.85 },
      { at: 0.8, h: 0.4 },
      { at: 0.92, h: 0.1 },
    ],
  },
  infinity: {
    amplitude: 28,
    keys: [
      { at: 0, h: 0.2 },
      { at: 0.15, h: 0.25 },
      { at: 0.22, h: 0.7 },
      { at: 0.35, h: 0.15 },
      { at: 0.45, h: 0.2 },
      { at: 0.5, h: 1.0 },
      { at: 0.58, h: 0.95 },
      { at: 0.68, h: 0.2 },
      { at: 0.82, h: 0.55 },
      { at: 0.95, h: 0.25 },
    ],
  },
};

export function elevationForCircuit(id: string): ElevationProfile | null {
  return ELEVATION_BY_CIRCUIT[id] ?? null;
}

export function proceduralElevation(seed: number): ElevationProfile {
  const amp = 20 + (seed % 16);
  const keys: { at: number; h: number }[] = [{ at: 0, h: 0.1 }];
  const n = 5 + (seed % 4);
  for (let i = 1; i <= n; i++) {
    const at = i / (n + 1);
    // Alternate plateaus with sharp peaks
    const peak = i % 2 === 1;
    keys.push({ at: at - 0.03, h: peak ? 0.15 : 0.7 });
    keys.push({ at, h: peak ? 0.95 : 0.2 });
    keys.push({ at: at + 0.04, h: peak ? 0.9 : 0.2 });
  }
  keys.push({ at: 0.98, h: 0.15 });
  return { amplitude: amp, keys };
}
