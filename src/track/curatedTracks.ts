import type { ControlPoint } from "./Track";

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
  {
    id: "monza",
    name: "Monza",
    seed: 101,
    points: [
      { x: -72, z: -17.1 },
      { x: -72, z: 17.1 },
      { x: -32.4, z: 38 },
      { x: 32.4, z: 38 },
      { x: 72, z: 17.1 },
      { x: 72, z: -17.1 },
      { x: 32.4, z: -38 },
      { x: 12, z: -22 },
      { x: -32.4, z: -38 },
    ],
  },
  {
    id: "spa",
    name: "Spa",
    seed: 202,
    points: [
      { x: -80, z: -10 },
      { x: -60, z: 32 },
      { x: -16, z: 52 },
      { x: 28, z: 54 },
      { x: 58, z: 30 },
      { x: 68, z: -4 },
      { x: 46, z: -30 },
      { x: 16, z: -14 },
      { x: -4, z: -38 },
      { x: -30, z: -28 },
      { x: -54, z: -42 },
      { x: -72, z: -26 },
    ],
  },
  {
    id: "suzuka",
    name: "Suzuka",
    seed: 303,
    points: [
      { x: -66, z: -26 },
      { x: -28, z: -54 },
      { x: 22, z: -56 },
      { x: 56, z: -28 },
      { x: 66, z: 8 },
      { x: 48, z: 40 },
      { x: 10, z: 54 },
      { x: -28, z: 48 },
      { x: -46, z: 20 },
      { x: -20, z: -2 },
      { x: -50, z: -14 },
    ],
  },
  {
    id: "silverstone",
    name: "Silverstone",
    seed: 404,
    points: [
      { x: -83.57, z: -18.19 },
      { x: -62.26, z: -41.88 },
      { x: -13.82, z: -54.55 },
      { x: 29.83, z: -47.79 },
      { x: 56.49, z: -18.58 },
      { x: 50.49, z: 14.58 },
      { x: 21.82, z: 37.8 },
      { x: -11.71, z: 50.54 },
      { x: -47.21, z: 42.78 },
      { x: -63.27, z: 24.76 },
      { x: -82.96, z: -2.12 },
    ],
  },
  {
    id: "montreal",
    name: "Montreal",
    seed: 505,
    points: [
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
  },
  {
    id: "singapore",
    name: "Singapore",
    seed: 606,
    points: [
      { x: -70, z: -20 },
      { x: -70, z: 24 },
      { x: -30, z: 44 },
      { x: 20, z: 46 },
      { x: 56, z: 24 },
      { x: 64, z: -8 },
      { x: 40, z: -30 },
      { x: 8, z: -18 },
      { x: -24, z: -38 },
      { x: -52, z: -34 },
    ],
  },
  {
    id: "austin",
    name: "Austin",
    seed: 707,
    points: [
      { x: -75.32, z: -22.86 },
      { x: -28.7, z: -58.79 },
      { x: 26.73, z: -55.05 },
      { x: 61.23, z: -18.35 },
      { x: 65.24, z: 22.31 },
      { x: 28.86, z: 48.94 },
      { x: -14.02, z: 59.28 },
      { x: -52.03, z: 42.04 },
      { x: -71.12, z: 16.65 },
      { x: -78.45, z: -4.51 },
    ],
  },
  {
    id: "interlagos",
    name: "Interlagos",
    seed: 808,
    points: [
      { x: -70, z: -14 },
      { x: -24, z: -56 },
      { x: 30, z: -54 },
      { x: 62, z: -18 },
      { x: 64, z: 22 },
      { x: 26, z: 48 },
      { x: -18, z: 52 },
      { x: -54, z: 28 },
      { x: -72, z: 0 },
    ],
  },
];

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
