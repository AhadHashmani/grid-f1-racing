import type { ControlPoint } from "./Track";

/**
 * Predestined circuits — each seed was verified clean + trainable (lap in ≤1 gen).
 * Random Layout only picks from this catalog so every “random” track is raceable.
 */
export type CuratedCircuit = {
  id: string;
  name: string;
  seed: number;
  points: ControlPoint[];
};

export const CURATED_CIRCUITS: CuratedCircuit[] = [
  {
    id: "aurora",
    name: "Aurora",
    seed: 101,
    points: [
      { x: 36.01, z: -31.54 },
      { x: 53.21, z: -5.86 },
      { x: 51.94, z: 32.26 },
      { x: 23.33, z: 56.59 },
      { x: -13.94, z: 55.03 },
      { x: -35.88, z: 30.13 },
      { x: -37.02, z: 4.22 },
      { x: -32.23, z: -21.67 },
      { x: -19.15, z: -46.07 },
      { x: 10.61, z: -45.26 },
    ],
  },
  {
    id: "ridge",
    name: "Ridge",
    seed: 202,
    points: [
      { x: -6.82, z: 50.26 },
      { x: -35.94, z: 38.59 },
      { x: -53.82, z: 12.12 },
      { x: -49.4, z: -22.93 },
      { x: -23.64, z: -47.3 },
      { x: 4.87, z: -52.17 },
      { x: 35.72, z: -39.3 },
      { x: 46.54, z: -11.51 },
      { x: 39.68, z: 17.43 },
      { x: 22.61, z: 38.5 },
    ],
  },
  {
    id: "canyon",
    name: "Canyon",
    seed: 303,
    points: [
      { x: -38.51, z: -43.87 },
      { x: -1.33, z: -53.47 },
      { x: 32.32, z: -39.93 },
      { x: 59.31, z: -15.7 },
      { x: 66.97, z: 20.0 },
      { x: 41.07, z: 49.99 },
      { x: 2.3, z: 57.56 },
      { x: -33.91, z: 40.27 },
      { x: -48.1, z: 14.79 },
      { x: -52.72, z: -14.54 },
    ],
  },
  {
    id: "harbor",
    name: "Harbor",
    seed: 404,
    points: [
      { x: 48.1, z: 6.88 },
      { x: 34.98, z: 31.35 },
      { x: 8.65, z: 49.09 },
      { x: -30.34, z: 47.1 },
      { x: -64.06, z: 28.23 },
      { x: -67.8, z: -12.15 },
      { x: -42.67, z: -38.29 },
      { x: -7.36, z: -54.87 },
      { x: 31.98, z: -51.2 },
      { x: 53.32, z: -21.49 },
    ],
  },
  {
    id: "summit",
    name: "Summit",
    seed: 505,
    points: [
      { x: -30.93, z: 22.87 },
      { x: -35.59, z: -0.62 },
      { x: -34.69, z: -26.19 },
      { x: -17.27, z: -45.26 },
      { x: 5.73, z: -43.46 },
      { x: 29.21, z: -33.51 },
      { x: 49.92, z: -16.41 },
      { x: 52.38, z: 16.94 },
      { x: 34.86, z: 40.4 },
      { x: 8.14, z: 48.64 },
      { x: -18.76, z: 43.9 },
    ],
  },
  {
    id: "delta",
    name: "Delta",
    seed: 606,
    points: [
      { x: 12.45, z: -49.33 },
      { x: 32.05, z: -32.02 },
      { x: 37.96, z: -7.11 },
      { x: 33.92, z: 14.25 },
      { x: 21.63, z: 35.0 },
      { x: 2.18, z: 48.2 },
      { x: -24.64, z: 45.01 },
      { x: -50.53, z: 25.3 },
      { x: -53.48, z: -6.89 },
      { x: -39.24, z: -33.04 },
      { x: -16.89, z: -49.69 },
    ],
  },
  {
    id: "mirage",
    name: "Mirage",
    seed: 707,
    points: [
      { x: 26.25, z: 47.5 },
      { x: -1.75, z: 47.64 },
      { x: -23.87, z: 34.29 },
      { x: -34.5, z: 13.49 },
      { x: -40.25, z: -10.54 },
      { x: -33.56, z: -36.47 },
      { x: -8.13, z: -48.28 },
      { x: 15.12, z: -42.65 },
      { x: 42.1, z: -34.95 },
      { x: 59.32, z: -4.02 },
      { x: 51.67, z: 29.35 },
    ],
  },
  {
    id: "volt",
    name: "Volt",
    seed: 808,
    points: [
      { x: -45.26, z: -13.88 },
      { x: -26.36, z: -37.04 },
      { x: -7.21, z: -54.75 },
      { x: 22.74, z: -49.45 },
      { x: 34.97, z: -22.38 },
      { x: 37.57, z: 2.66 },
      { x: 34.39, z: 27.56 },
      { x: 17.41, z: 45.86 },
      { x: -8.53, z: 53.54 },
      { x: -34.42, z: 41.48 },
      { x: -51.81, z: 15.63 },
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
