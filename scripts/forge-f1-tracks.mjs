/**
 * Forge distinct F1-style layouts (not ovals), validate clean + trainable,
 * write curatedTracks.ts.
 */
import { writeFileSync } from "node:fs";
import { TRACK_WIDTH } from "../src/track/defaultTrack.ts";
import { isCleanLayout, sanitizeControlPoints } from "../src/track/layoutSanitize.ts";
import { FastTrack } from "../src/sim/FastTrack.ts";
import { FastTrainer } from "../src/sim/FastTrainer.ts";

function shapeStats(points) {
  let cx = 0;
  let cz = 0;
  for (const p of points) {
    cx += p.x;
    cz += p.z;
  }
  cx /= points.length;
  cz /= points.length;
  const rs = points.map((p) => Math.hypot(p.x - cx, p.z - cz));
  const mean = rs.reduce((a, b) => a + b, 0) / rs.length;
  const variance = rs.reduce((a, r) => a + (r - mean) ** 2, 0) / rs.length;
  const cv = Math.sqrt(variance) / mean;
  const xs = points.map((p) => p.x);
  const zs = points.map((p) => p.z);
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...zs) - Math.min(...zs);
  const aspect = w / Math.max(1, h);
  return { cv, aspect, mean, w, h, len: 0 };
}

/** Parallel-sided stadium (Monza / Adelaide vibe). */
function stadium(w, h, kink = null) {
  const pts = [
    { x: -w, z: -h * 0.45 },
    { x: -w, z: h * 0.45 },
    { x: -w * 0.45, z: h },
    { x: w * 0.45, z: h },
    { x: w, z: h * 0.45 },
    { x: w, z: -h * 0.45 },
    { x: w * 0.45, z: -h },
  ];
  if (kink) pts.push(kink);
  pts.push({ x: -w * 0.45, z: -h });
  return pts;
}

const TEMPLATES = {
  monza: () =>
    stadium(72, 38, { x: 12, z: -22 }), // Ascari kink on return

  spa: () => [
    { x: -80, z: -10 },
    { x: -60, z: 32 },
    { x: -16, z: 52 },
    { x: 28, z: 54 },
    { x: 58, z: 30 },
    { x: 68, z: -4 },
    { x: 46, z: -30 },
    { x: 16, z: -14 }, // Bus Stop
    { x: -4, z: -38 },
    { x: -30, z: -28 },
    { x: -54, z: -42 },
    { x: -72, z: -26 },
  ],

  bahrain: () => stadium(76, 36, { x: -20, z: -24 }),

  imola: () => stadium(70, 34, { x: 28, z: -14 }),

  suzuka: () => [
    { x: -66, z: -26 },
    { x: -28, z: -54 },
    { x: 22, z: -56 },
    { x: 56, z: -28 },
    { x: 66, z: 8 },
    { x: 48, z: 40 },
    { x: 10, z: 54 },
    { x: -28, z: 48 },
    { x: -46, z: 20 },
    { x: -20, z: -2 }, // Degner indent
    { x: -50, z: -14 },
  ],

  silverstone: () => [
    { x: -76, z: -6 },
    { x: -58, z: -38 },
    { x: -14, z: -52 },
    { x: 28, z: -46 },
    { x: 54, z: -18 },
    { x: 48, z: 14 },
    { x: 20, z: 36 },
    { x: -12, z: 48 },
    { x: -44, z: 38 },
    { x: -66, z: 12 },
    { x: -74, z: -2 },
  ],

  // Triangle — three big corners (Jeddah / street vibe)
  jeddah: () => [
    { x: 0, z: -62 },
    { x: 48, z: -40 },
    { x: 64, z: 0 },
    { x: 42, z: 40 },
    { x: 0, z: 56 },
    { x: -42, z: 40 },
    { x: -64, z: 0 },
    { x: -48, z: -40 },
  ],

  // Kidney with soft indent (Interlagos)
  interlagos: () => [
    { x: -64, z: -18 },
    { x: -28, z: -54 },
    { x: 24, z: -56 },
    { x: 58, z: -22 },
    { x: 60, z: 18 },
    { x: 28, z: 46 },
    { x: -12, z: 52 },
    { x: -48, z: 32 },
    { x: -68, z: 4 },
    { x: -66, z: -8 },
  ],

  // Tall amphitheatre (Austin / COTA)
  austin: () => [
    { x: -74, z: -16 },
    { x: -28, z: -56 },
    { x: 26, z: -54 },
    { x: 60, z: -18 },
    { x: 64, z: 22 },
    { x: 28, z: 48 },
    { x: -14, z: 58 },
    { x: -50, z: 40 },
    { x: -70, z: 10 },
    { x: -74, z: -4 },
  ],

  // Narrow technical (Hungaroring)
  hungaro: () => [
    { x: -54, z: -48 },
    { x: -6, z: -58 },
    { x: 40, z: -40 },
    { x: 58, z: -4 },
    { x: 46, z: 32 },
    { x: 8, z: 52 },
    { x: -32, z: 52 },
    { x: -58, z: 24 },
    { x: -62, z: -8 },
    { x: -56, z: -32 },
  ],

  // Wide teardrop (Montreal / Gilles Villeneuve)
  montreal: () => [
    { x: -78, z: -8 },
    { x: -78, z: 18 },
    { x: -40, z: 40 },
    { x: 10, z: 48 },
    { x: 50, z: 32 },
    { x: 68, z: 0 },
    { x: 50, z: -32 },
    { x: 10, z: -48 },
    { x: -40, z: -40 },
  ],

  // Squashed oval + hard right complex (Singapore-ish)
  singapore: () => [
    { x: -70, z: -20 },
    { x: -70, z: 24 },
    { x: -30, z: 44 },
    { x: 20, z: 46 },
    { x: 56, z: 24 },
    { x: 64, z: -8 },
    { x: 40, z: -30 },
    { x: 8, z: -18 }, // marina bay kink
    { x: -24, z: -38 },
    { x: -52, z: -34 },
  ],
};

function roundPts(pts) {
  return pts.map((p) => ({
    x: Math.round(p.x * 100) / 100,
    z: Math.round(p.z * 100) / 100,
  }));
}

const DISPLAY = {
  monza: "Monza",
  spa: "Spa",
  bahrain: "Bahrain",
  imola: "Imola",
  suzuka: "Suzuka",
  silverstone: "Silverstone",
  jeddah: "Jeddah",
  interlagos: "Interlagos",
  austin: "Austin",
  hungaro: "Hungaro",
  montreal: "Montreal",
  singapore: "Singapore",
};

const results = [];
for (const [id, build] of Object.entries(TEMPLATES)) {
  const raw = build();
  let pts = isCleanLayout(raw, TRACK_WIDTH) ? raw : sanitizeControlPoints(raw, TRACK_WIDTH);
  const clean = isCleanLayout(pts, TRACK_WIDTH);
  const track = new FastTrack(pts, TRACK_WIDTH);
  const train = new FastTrainer(track, 32, 2800).trainUntilLap(12);
  const stats = shapeStats(pts);
  stats.len = track.totalLength;
  const distinct = stats.cv > 0.11 || Math.abs(stats.aspect - 1) > 0.3;
  const pass = clean && train.success && distinct;
  console.log(
    `${pass ? "OK" : "FAIL"} ${id} clean=${clean} train=${train.success} g=${train.generations} cv=${stats.cv.toFixed(3)} aspect=${stats.aspect.toFixed(2)} len=${stats.len.toFixed(0)}`,
  );
  results.push({ id, pts: roundPts(pts), pass, stats, train });
}

const good = results
  .filter((r) => r.pass)
  .sort((a, b) => b.stats.cv + Math.abs(b.stats.aspect - 1) * 0.15 - (a.stats.cv + Math.abs(a.stats.aspect - 1) * 0.15))
  .slice(0, 8);

console.log(`\nforged ${good.length} keepers from ${results.length} templates`);
if (good.length < 8) {
  console.error("Need 8 distinct trainable circuits");
  process.exit(1);
}

let out = `import type { ControlPoint } from "./Track";

/**
 * Predestined F1-inspired circuits — distinct shapes (straights, hairpins,
 * chicanes — not ovals). Each verified clean + trainable.
 * Random Layout cycles this catalog.
 */
export type CuratedCircuit = {
  id: string;
  name: string;
  seed: number;
  points: ControlPoint[];
};

export const CURATED_CIRCUITS: CuratedCircuit[] = [
`;

good.forEach((r, i) => {
  const display = DISPLAY[r.id] ?? r.id;
  out += `  {\n    id: "${r.id}",\n    name: "${display}",\n    seed: ${(i + 1) * 101},\n    points: [\n`;
  for (const p of r.pts) out += `      { x: ${p.x}, z: ${p.z} },\n`;
  out += `    ],\n  },\n`;
});

out += `];

let nextIndex = 0;

/** Cycle through predestined circuits (deterministic order, wraps). */
export function pickPredestinedTrack(): CuratedCircuit {
  const circuit = CURATED_CIRCUITS[nextIndex % CURATED_CIRCUITS.length];
  nextIndex += 1;
  return {
    ...circuit,
    points: circuit.points.map((p) => ({ ...p })),
  };
}

export function resetPredestinedCursor(index = 0) {
  nextIndex = index;
}
`;

writeFileSync(new URL("../src/track/curatedTracks.ts", import.meta.url), out);
console.log("wrote src/track/curatedTracks.ts");
for (const r of good) {
  console.log(`  keep ${r.id} cv=${r.stats.cv.toFixed(3)} aspect=${r.stats.aspect.toFixed(2)}`);
}
