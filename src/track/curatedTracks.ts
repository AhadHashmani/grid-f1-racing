import type { ControlPoint } from "./Track";

/**
 * Predestined F1-inspired circuits — large distinct layouts (straights, hairpins,
 * chicanes). Each verified clean + trainable.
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
      { x: -111.6, z: -26.51 },
      { x: -111.6, z: 26.51 },
      { x: -50.22, z: 58.9 },
      { x: 50.22, z: 58.9 },
      { x: 111.6, z: 26.51 },
      { x: 111.6, z: -26.51 },
      { x: 50.22, z: -58.9 },
      { x: 18.6, z: -34.1 },
      { x: -50.22, z: -58.9 },
    ],
  },
  {
    id: "spa",
    name: "Spa",
    seed: 202,
    points: [
      { x: -124, z: -15.5 },
      { x: -93, z: 49.6 },
      { x: -24.8, z: 80.6 },
      { x: 43.4, z: 83.7 },
      { x: 89.9, z: 46.5 },
      { x: 105.4, z: -6.2 },
      { x: 71.3, z: -46.5 },
      { x: 24.8, z: -21.7 },
      { x: -6.2, z: -58.9 },
      { x: -46.5, z: -43.4 },
      { x: -83.7, z: -65.1 },
      { x: -111.6, z: -40.3 },
    ],
  },
  {
    id: "suzuka",
    name: "Suzuka",
    seed: 303,
    points: [
      { x: -102.3, z: -40.3 },
      { x: -43.4, z: -83.7 },
      { x: 34.1, z: -86.8 },
      { x: 86.8, z: -43.4 },
      { x: 102.3, z: 12.4 },
      { x: 74.4, z: 62 },
      { x: 15.5, z: 83.7 },
      { x: -43.4, z: 74.4 },
      { x: -71.3, z: 31 },
      { x: -31, z: -3.1 },
      { x: -77.5, z: -21.7 },
    ],
  },
  {
    id: "silverstone",
    name: "Silverstone",
    seed: 404,
    points: [
      { x: -129.53, z: -28.19 },
      { x: -96.5, z: -64.91 },
      { x: -21.42, z: -84.55 },
      { x: 46.24, z: -74.07 },
      { x: 87.56, z: -28.8 },
      { x: 78.26, z: 22.6 },
      { x: 33.82, z: 58.59 },
      { x: -18.15, z: 78.34 },
      { x: -73.18, z: 66.31 },
      { x: -98.07, z: 38.38 },
      { x: -128.59, z: -3.29 },
    ],
  },
  {
    id: "montreal",
    name: "Montreal",
    seed: 505,
    points: [
      { x: -120.9, z: -12.4 },
      { x: -120.9, z: 27.9 },
      { x: -62, z: 62 },
      { x: 15.5, z: 74.4 },
      { x: 77.5, z: 49.6 },
      { x: 105.4, z: 0 },
      { x: 77.5, z: -49.6 },
      { x: 15.5, z: -74.4 },
      { x: -62, z: -62 },
    ],
  },
  {
    id: "singapore",
    name: "Singapore",
    seed: 606,
    points: [
      { x: -108.5, z: -31 },
      { x: -108.5, z: 37.2 },
      { x: -46.5, z: 68.2 },
      { x: 31, z: 71.3 },
      { x: 86.8, z: 37.2 },
      { x: 99.2, z: -12.4 },
      { x: 62, z: -46.5 },
      { x: 12.4, z: -27.9 },
      { x: -37.2, z: -58.9 },
      { x: -80.6, z: -52.7 },
    ],
  },
  {
    id: "austin",
    name: "Austin",
    seed: 707,
    points: [
      { x: -116.75, z: -35.43 },
      { x: -44.48, z: -91.12 },
      { x: 41.43, z: -85.33 },
      { x: 94.91, z: -28.44 },
      { x: 101.12, z: 34.58 },
      { x: 44.73, z: 75.86 },
      { x: -21.73, z: 91.88 },
      { x: -80.65, z: 65.16 },
      { x: -110.24, z: 25.81 },
      { x: -121.6, z: -6.99 },
    ],
  },
  {
    id: "interlagos",
    name: "Interlagos",
    seed: 808,
    points: [
      { x: -108.5, z: -21.7 },
      { x: -37.2, z: -86.8 },
      { x: 46.5, z: -83.7 },
      { x: 96.1, z: -27.9 },
      { x: 99.2, z: 34.1 },
      { x: 40.3, z: 74.4 },
      { x: -27.9, z: 80.6 },
      { x: -83.7, z: 43.4 },
      { x: -111.6, z: 0 },
    ],
  },
  {
    id: "corkscrew",
    name: "Corkscrew Hills",
    seed: 909,
    points: [
      { x: -120, z: -10 },
      { x: -95, z: 55 },
      { x: -30, z: 88 },
      { x: 40, z: 95 },
      { x: 95, z: 55 },
      { x: 115, z: 5 },
      { x: 85, z: -45 },
      { x: 25, z: -25 },
      { x: -15, z: -70 },
      { x: -55, z: -40 },
      { x: -90, z: -75 },
      { x: -118, z: -45 },
    ],
  },
  {
    id: "infinity",
    name: "Infinity Loop",
    seed: 1010,
    // Wide twisted stadium — reads as a looping ribbon without self-crossing
    points: [
      { x: -130, z: 0 },
      { x: -100, z: 50 },
      { x: -40, z: 70 },
      { x: 20, z: 45 },
      { x: 50, z: 5 },
      { x: 25, z: -40 },
      { x: -30, z: -65 },
      { x: -85, z: -55 },
      { x: -125, z: -20 },
      { x: -90, z: 25 },
      { x: -20, z: 55 },
      { x: 55, z: 60 },
      { x: 110, z: 25 },
      { x: 125, z: -15 },
      { x: 90, z: -55 },
      { x: 30, z: -70 },
      { x: -50, z: -50 },
      { x: -110, z: -30 },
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
