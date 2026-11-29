import type { ControlPoint } from "./Track";
import { pickPredestinedTrack } from "./curatedTracks";
import { isCleanLayout, sanitizeControlPoints } from "./layoutSanitize";

export { CURATED_CIRCUITS, pickPredestinedTrack } from "./curatedTracks";

/** Default F1-inspired closed circuit control points (XZ plane). */
export const DEFAULT_CONTROL_POINTS: ControlPoint[] = [
  { x: 0, z: -52 },
  { x: 30, z: -56 },
  { x: 56, z: -38 },
  { x: 62, z: -8 },
  { x: 50, z: 22 },
  { x: 24, z: 40 },
  { x: -6, z: 52 },
  { x: -34, z: 46 },
  { x: -56, z: 24 },
  { x: -62, z: -6 },
  { x: -46, z: -32 },
  { x: -18, z: -48 },
];

/** Slightly wider asphalt so walls read clearly and bots have room to learn. */
export const TRACK_WIDTH = 16;
/** Denser samples = smoother continuous walls on generated layouts. */
export const TRACK_SAMPLES = 240;

/**
 * Build a real closed racing loop: points in angular order with smooth
 * radius modulation — never spaghetti / figure-8 / self-folding bases.
 */
function buildRacingLoop(
  rnd: () => number,
  nodeCount: number,
): ControlPoint[] {
  const n = Math.max(8, Math.min(14, nodeCount));
  const baseR = 42 + rnd() * 16;
  // Keep amplitude well below base radius so the ribbon cannot cross itself
  const a1 = (0.08 + rnd() * 0.12) * baseR;
  const a2 = (0.04 + rnd() * 0.08) * baseR;
  const a3 = (0.02 + rnd() * 0.05) * baseR;
  const p1 = rnd() * Math.PI * 2;
  const p2 = rnd() * Math.PI * 2;
  const p3 = rnd() * Math.PI * 2;
  const rot = rnd() * Math.PI * 2;
  const stretchX = 0.92 + rnd() * 0.2;
  const stretchZ = 0.92 + rnd() * 0.2;

  const pts: ControlPoint[] = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    const r =
      baseR +
      a1 * Math.sin(a + p1) +
      a2 * Math.sin(2 * a + p2) +
      a3 * Math.sin(3 * a + p3);
    const x = Math.cos(a) * r * stretchX;
    const z = Math.sin(a) * r * stretchZ;
    pts.push({ x, z });
  }
  return pts;
}

/**
 * UI “Random Layout” — returns the next predestined, pre-tested circuit.
 * Not live-procedural: every pick is a known trainable racing loop.
 */
export function nextPredestinedLayout(): {
  id: string;
  name: string;
  points: ControlPoint[];
} {
  const c = pickPredestinedTrack();
  return { id: c.id, name: c.name, points: c.points };
}

/**
 * Procedural closed circuit for probes/tests (seeded).
 * Production Random Layout uses {@link nextPredestinedLayout} instead.
 */
export function generateRandomTrack(seed = Date.now()): ControlPoint[] {
  let s = seed >>> 0;
  const rnd = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0xffffffff;
  };

  for (let attempt = 0; attempt < 16; attempt++) {
    const nodes = 9 + Math.floor(rnd() * 5); // 9–13
    const raw = buildRacingLoop(rnd, nodes);
    // Tiny jitter so loops aren't identical — still angularly ordered
    const jitter = attempt < 6 ? 3.5 : 1.5;
    const nudged = raw.map((p) => ({
      x: p.x + (rnd() - 0.5) * jitter,
      z: p.z + (rnd() - 0.5) * jitter,
    }));
    const cleaned = sanitizeControlPoints(nudged, TRACK_WIDTH);
    if (isCleanLayout(cleaned, TRACK_WIDTH)) return cleaned;
  }

  // Guaranteed-clean oval-ish fallback
  const safe = buildRacingLoop(rnd, 10);
  return sanitizeControlPoints(safe, TRACK_WIDTH);
}
