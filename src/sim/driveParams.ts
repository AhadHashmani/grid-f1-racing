/** Continuous-drive parameters for training and the learned driver's timed replay. */
export const DRIVE = {
  accel: 21,
  maxSpeed: 26,
  /** Cap yaw rate so full steer can't carve mini doughnuts. */
  rotSpeed: 2.05,
  brakeThresh: 0.55,
  throttleThresh: 0.45,
  brakeMult: 1.55,
  drag: 0.08,
  minThrottle: 0.09,
  steerBase: 0.31,
  steerSpeed: 0.63,
  /** Need real speed before full steer authority — kills spot-turns. */
  steerSpeedGate: 8.5,
  steerMinAuth: 0.16,
  frontSlow: 0.38,
  frontMin: 7.5,
  frontScale: 18,
  /** Dense forward fan — more beams = earlier corner / wall reads for the NN. */
  rayCount: 21,
  rayRange: 34,
  raySpread: Math.PI * 1.05,
  /** Extra non-ray inputs after the fan: speed, lateral, align, curvature, sideBias, line bearing, corner speed. */
  senseExtras: 7,
  /**
   * Half car width incl. front wing (~1.7 @ 1.05 scale).
   * Walls are impassable at asphaltEdge − this — body never crosses the face.
   */
  carHalf: 1.15,
  /** Nose tip distance ahead of car origin (matches CarMesh frontWing @ 1.05 scale). */
  carNose: 2.15,
  /** Rear wing distance behind car origin. */
  carTail: 1.65,
  /** Half-width of front/rear wings for corner collision checks. */
  carWingHalf: 0.88,
  /** Extra safety gap inside the wall face so meshes never touch/pierce barriers. */
  wallMargin: 0.12,
  /** Max travel per collision sub-step — keep under ~half wall thickness (CCD). */
  wallStep: 0.18,
  /** Ray steps — finer = walls read earlier/clearer for the NN. */
  rayStep: 0.28,
  /** Swept samples along each move segment (continuous collision). */
  sweepSamples: 5,
  /** Visual + physical barrier depth past asphalt face (thicker = less tunneling). */
  wallDepth: 1.35,
} as const;

/** Driveable half-width (asphalt edge minus car body). */
export function driveHalf(trackWidth: number): number {
  return trackWidth * 0.5 - DRIVE.carHalf;
}

/** Absolute lateral where a ray considers the wall hit (asphalt face). */
export function wallFace(trackWidth: number): number {
  return trackWidth * 0.5;
}

/** How much of commanded steer is allowed at the current speed. */
export function steerAuthority(speed: number): number {
  return Math.max(
    DRIVE.steerMinAuth,
    Math.min(1, Math.abs(speed) / DRIVE.steerSpeedGate),
  );
}

/** Total NN input size (ray fan + extras). */
export function senseInputSize(): number {
  return DRIVE.rayCount + DRIVE.senseExtras;
}

/** Hidden layer width for new brains (scales with sensor count). */
export const BRAIN_HIDDEN = 24;
