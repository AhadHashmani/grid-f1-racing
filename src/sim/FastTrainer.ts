import { FastBrain } from "./FastBrain";
import { FastTrack } from "./FastTrack";
import { LINE_KNOTS, NO_LINE, RacingLine, type LineChoice, type LineRef, type LineSpec } from "./RacingLine";
import { TrainingSession } from "./TrainingSession";
import { BRAIN_HIDDEN, DRIVE, senseInputSize, steerAuthority } from "./driveParams";

export type LapState = {
  x: number;
  z: number;
  yaw: number;
  speed: number;
  alive: boolean;
  progress: number;
  bestProgress: number;
  checkpoint: number;
  laps: number;
  score: number;
  lastCpFrame: number;
  framesAlive: number;
  lastSteer: number;
  lastThrottle: number;
  lastBrake: number;
  topSpeed: number;
  distanceDriven: number;
  peakDeceleration: number;
  sectorTimes: number[];
  crashed: boolean;
  wallContacts: number;
  lastContact: { x: number; z: number; nx: number; nz: number; strength: number } | null;
};

export type AgentState = LapState & {
  brain: FastBrain;
  /** Analytic teacher that generates imitation examples. */
  coach: boolean;
  telemetry: DriverTelemetry;
};

export type DriverTelemetry = {
  x: number;
  z: number;
  yaw: number;
  progress: number;
  input: Float32Array;
  hidden: Float32Array;
  raw: Float32Array;
  coachBlend: number;
  imitated: boolean;
};

const RAYS = DRIVE.rayCount;
export const FAST_INPUTS = senseInputSize();
export const POLICY_STEP_SECONDS = 1 / 48;
/** Lap-time evolution-strategy candidates tried after the line/pace search. */
const ES_TRIALS = 60;
/** Analytic racing-line candidates scored per base line. */
const LINE_EVALS = 1600;

export type LapControls = { throttle: number; steer: number; brake: number };

export type TimedLap<State extends LapState = LapState> = {
  readonly state: State;
  readonly done: boolean;
  readonly lapTime: number | null;
  /** Interpolated finish time for races that end on the same simulation tick. */
  readonly crossingTime: number | null;
  step(): void;
};

export type PolicyLap = TimedLap<AgentState>;

export class FastTrainer {
  track: FastTrack;
  agents: AgentState[] = [];
  generation = 1;
  bestScore = 0;
  population: number;
  maxFrames: number;
  checkpoints: number[];
  frame = 0;
  champion: FastBrain | null = null;
  championLapTime: number | null = null;
  /** Index of the current generation leader (highest score / progress). */
  leaderIndex = 0;
  private readonly racingLines = new Map<string, RacingLine>();
  private readonly cornerSpeeds = new Float32Array(256);
  private out = new Float32Array(3);
  private input = new Float32Array(FAST_INPUTS);
  private finishedLapThisGen = false;
  private validationAttemptedThisGen = false;
  private distillation: Generator<void, FastBrain> | null = null;
  private validation: PolicyLap | null = null;
  imitationSamples = 0;
  private distillationStart = 0;
  private distillationTarget = 1;
  qualificationAttempts = 0;
  private qualifyingEarly = false;
  trainingError: number | null = null;
  observation: TrainingSession | null = null;
  championDriver: number | null = null;
  private observedCandidate: number | null = null;
  private testedLearner = false;
  private paceSearch: Generator<void> | null = null;
  private paceSearchDone = false;
  private incumbent: FastBrain | null = null;
  private preciseChampionTime = Infinity;
  readonly paceResults: { line: LineChoice; time: number | null; personalBest: boolean; sectors: number[] }[] = [];
  paceTrials = 0;
  paceCleanTrials = 0;
  paceBaseline: number | null = null;

  constructor(track: FastTrack, population = 32, maxFrames = 2800) {
    this.track = track;
    this.population = population;
    this.maxFrames = maxFrames;
    const n = Math.max(28, Math.round(track.totalLength / 9));
    this.checkpoints = [];
    for (let i = 1; i <= n; i++) this.checkpoints.push(i / (n + 1));
    this.buildCornerSpeeds();
  }

  private buildCornerSpeeds() {
    const limits = this.cornerSpeeds;
    const total = this.track.totalLength;
    const span = 4 / total;
    for (let i = 0; i < limits.length; i++) {
      const progress = i / limits.length;
      const before = this.track.sampleAtProgress(progress - span);
      const after = this.track.sampleAtProgress(progress + span);
      const angle = Math.atan2(before.tz * after.tx - before.tx * after.tz, before.tx * after.tx + before.tz * after.tz);
      const curvature = Math.abs(angle) / 8;
      limits[i] = Math.max(7, Math.min(DRIVE.maxSpeed, Math.sqrt(11 / Math.max(0.001, curvature))));
    }
    // Back-propagate an attainable braking curve through the finish-line seam.
    const interval = total / limits.length;
    for (let i = limits.length * 2 - 1; i >= 0; i--) {
      const index = i % limits.length;
      const next = limits[(index + 1) % limits.length];
      limits[index] = Math.min(limits[index], Math.sqrt(next * next + 2 * 6.5 * interval));
    }
  }

  resetPopulation(seeded = true) {
    this.agents = [];
    this.finishedLapThisGen = false;
    this.validationAttemptedThisGen = false;
    for (let i = 0; i < this.population; i++) {
      let brain: FastBrain;
      const coach = i < 4; // dedicated teachers for every layout
      if (coach || (seeded && i < 14)) {
        brain = FastBrain.centerlineSeed(FAST_INPUTS);
        if (!coach && i > 0) brain.mutate(0.04 + (i - 4) * 0.018);
      } else if (this.champion) {
        if (i < 7) brain = this.champion.clone();
        else if (i % 2 === 0) {
          brain = FastBrain.crossover(this.champion, this.champion);
          brain.mutate(0.07 + Math.random() * 0.16);
        } else {
          brain = this.champion.clone();
          brain.mutate(0.05 + Math.random() * 0.18);
        }
      } else {
        brain = new FastBrain(FAST_INPUTS, BRAIN_HIDDEN, 3);
      }
      this.agents.push(this.spawn(brain, (i % 5) - 2, i, coach));
    }
    this.frame = 0;
    this.leaderIndex = 0;
  }

  /** Start fresh track exposure while preserving each car’s weights through its own retries. */
  startObservation(incumbent: FastBrain | null = null) {
    this.startFresh();
    this.incumbent = incumbent;
    this.agents = this.agents.map((agent, i) => {
      if (!agent.coach && i % 3 === 0) agent.brain.randomize(0.3);
      return this.spawn(agent.brain, (i % 5) - 2, i, agent.coach, -3);
    });
    this.observation = new TrainingSession(this.agents, this.track.totalLength);
  }

  get observationDone() {
    return !!this.observation?.showcaseDone && !!this.champion && this.paceSearchDone && !this.validation;
  }

  private spawn(brain: FastBrain, lane: number, gridIndex = 0, coach = false, along = gridIndex % 4): AgentState {
    const lap = this.createLapState(lane, along, along === -3 ? 5 : 5 + (gridIndex % 3));
    return {
      ...lap, brain, coach,
      telemetry: {
        x: lap.x, z: lap.z, yaw: lap.yaw, progress: lap.progress,
        input: new Float32Array(FAST_INPUTS),
        hidden: new Float32Array(brain.hidden),
        raw: new Float32Array(3),
        coachBlend: 0, imitated: false,
      },
    };
  }

  private createLapState(lane: number, along: number, speed: number): LapState {
    const s = this.track.getSpawn(lane, along);
    let checkpoint = 0;
    while (checkpoint < this.checkpoints.length && s.progress >= this.checkpoints[checkpoint]) {
      checkpoint += 1;
    }
    return {
      x: s.x,
      z: s.z,
      yaw: s.yaw,
      speed,
      alive: true,
      progress: s.progress,
      bestProgress: s.progress,
      checkpoint,
      laps: 0,
      score: 0,
      lastCpFrame: 0,
      framesAlive: 0,
      lastSteer: 0,
      lastThrottle: 0,
      lastBrake: 0,
      topSpeed: speed,
      distanceDriven: 0,
      peakDeceleration: 0,
      sectorTimes: [],
      crashed: false,
      wallContacts: 0,
      lastContact: null,
    };
  }

  /**
   * Pure-pursuit teacher: aim at a centerline point ahead.
   * Labels are computed first; optional magnet only nudges pose after labeling
   * so imitate() sees sensor→action pairs that match race physics.
   */
  private coachDrive(a: Pick<LapState, "x" | "z" | "progress">, out: Float32Array, magnet = true) {
    const lateral = this.input[RAYS + 1];
    const absLat = Math.abs(lateral);
    const front = this.input[Math.floor(RAYS / 2)];
    const bearing = this.input[RAYS + 5];
    const curvature = Math.abs(this.input[RAYS + 3]);
    const speed = this.input[RAYS];
    // Early lifts on tight corners, with proportional braking if entry speed is too high.
    const cornerExit = 1 - Math.max(0, Math.abs(bearing) - 0.18) * 0.88;
    const wallClearance = 1 - curvature * 0.1 - Math.max(0, 0.45 - front) * 0.55;
    const target = Math.max(0.27, Math.min(this.input[RAYS + 6], cornerExit, wallClearance));
    const delta = target - speed;
    out[0] = Math.max(0.06, Math.min(1, 0.72 + delta * 4));
    out[1] = Math.max(-1, Math.min(1, bearing * 1.75 + lateral * 0.28));
    out[2] = Math.max(0.015, Math.min(0.9, -delta * 3.6));

    // Soft magnet AFTER labels — keeps teachers on ribbon without poisoning imitate
    if (magnet && absLat > 0.12) {
      const pull = Math.min(0.62, absLat * 0.42);
      const cen = this.track.sampleAtProgress(a.progress);
      a.x += (cen.x - a.x) * pull * 0.24;
      a.z += (cen.z - a.z) * pull * 0.24;
    }
  }

  startFresh() {
    this.generation = 1;
    this.bestScore = 0;
    this.champion = null;
    this.championLapTime = null;
    this.distillation = null;
    this.validation = null;
    this.imitationSamples = 0;
    this.qualificationAttempts = 0;
    this.qualifyingEarly = false;
    this.trainingError = null;
    this.observation = null;
    this.championDriver = null;
    this.observedCandidate = null;
    this.testedLearner = false;
    this.paceSearch = null;
    this.paceSearchDone = false;
    this.incumbent = null;
    this.preciseChampionTime = Infinity;
    this.paceResults.length = 0;
    this.paceTrials = 0;
    this.paceCleanTrials = 0;
    this.paceBaseline = null;
    this.resetPopulation(true);
  }

  private lineFor(ref: LineRef) {
    const choice = ref.racingLine;
    if (!choice) return undefined;
    const spec = ref.lineSpec;
    const key = spec ? `${choice}:${spec.deltas.map((d) => d.toFixed(3)).join(",")}` : `${choice}`;
    let line = this.racingLines.get(key);
    if (!line) {
      // Optimizer candidates are one-shot; keep the cache to presets, champions and a few recent specs.
      if (this.racingLines.size > 24) this.racingLines.clear();
      line = new RacingLine(this.track, choice, spec);
      this.racingLines.set(key, line);
    }
    return line;
  }

  private sense(a: Pick<LapState, "x" | "z" | "yaw" | "speed" | "progress">, ref: LineRef = NO_LINE) {
    const choice = ref.racingLine;
    for (let i = 0; i < RAYS; i++) {
      const t = i / (RAYS - 1);
      const rel = DRIVE.raySpread / 2 - DRIVE.raySpread * t;
      const ang = a.yaw + rel;
      this.input[i] = this.track.raycast(
        a.x,
        a.z,
        Math.sin(ang),
        Math.cos(ang),
        DRIVE.rayRange,
        a.progress,
      );
    }
    const proj = this.track.project(a.x, a.z, a.progress);
    this.input[RAYS] = Math.min(1, a.speed / DRIVE.maxSpeed);
    const line = this.lineFor(ref);
    const reference = line?.sample(proj.progress);
    this.input[RAYS + 1] = Math.max(-1, Math.min(1, (proj.lateral - (reference?.offset ?? 0)) / (this.track.width * 0.5)));
    this.input[RAYS + 2] = Math.sin(a.yaw) * proj.tx + Math.cos(a.yaw) * proj.tz;
    // Look-ahead curvature: how much the ribbon turns over the next ~12m
    const total = Math.max(this.track.totalLength, 1);
    const here = this.track.sampleAtProgress(proj.progress);
    const ahead = this.track.sampleAtProgress(proj.progress + 12 / total);
    let turn = Math.atan2(ahead.tx, ahead.tz) - Math.atan2(here.tx, here.tz);
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    this.input[RAYS + 3] = Math.max(-1, Math.min(1, turn * 1.8));
    // Side bias from outer rays (left clear − right clear)
    const left = this.input[0];
    const right = this.input[RAYS - 1];
    this.input[RAYS + 4] = Math.max(-1, Math.min(1, left - right));
    const paceIndex = proj.progress * this.cornerSpeeds.length;
    const paceStart = Math.floor(paceIndex);
    const pace = this.cornerSpeeds[paceStart];
    const paceNext = this.cornerSpeeds[(paceStart + 1) % this.cornerSpeeds.length];
    this.input[RAYS + 6] = (reference?.speed ?? (pace + (paceNext - pace) * (paceIndex - paceStart))) / DRIVE.maxSpeed;
    const front = this.input[Math.floor(RAYS / 2)];
    const offset = Math.abs(this.input[RAYS + 1]);
    const curve = Math.abs(this.input[RAYS + 3]);
    let look = choice ? 4.6 + a.speed * 0.22 : 5 + a.speed * 0.25;
    if (front < 0.43 || offset > 0.45 || (choice && curve > 0.45)) look *= 0.72;
    const lookAhead = proj.progress + look / total;
    const target = line?.sample(lookAhead) ?? this.track.sampleAtProgress(lookAhead);
    const headingError = Math.atan2(target.x - a.x, target.z - a.z) - a.yaw;
    this.input[RAYS + 5] = Math.max(-1, Math.min(1, Math.atan2(Math.sin(headingError), Math.cos(headingError))));
    return proj;
  }

  private stepAgent(a: AgentState, dt: number) {
    if (!a.alive) return;
    const proj0 = this.sense(a);
    const telemetry = a.telemetry;
    telemetry.x = a.x;
    telemetry.z = a.z;
    telemetry.yaw = a.yaw;
    telemetry.progress = a.progress;
    telemetry.input.set(this.input);
    a.brain.think(this.input, this.out);
    telemetry.raw.set(this.out);
    a.brain.copyActivationsTo(telemetry.hidden);
    telemetry.coachBlend = Number(a.coach);
    telemetry.imitated = false;

    let throttle: number;
    let steer: number;
    let brake: number;

    if (a.coach) {
      // Teacher drives; NN imitates so a usable champion brain emerges
      this.coachDrive(a, this.out, !this.observation);
      const error = (Math.abs(telemetry.raw[0] - this.out[0]) +
        Math.abs(telemetry.raw[1] - this.out[1]) + Math.abs(telemetry.raw[2] - this.out[2])) / 3;
      this.trainingError = this.trainingError === null ? error : this.trainingError * 0.99 + error * 0.01;
      a.brain.imitate(this.input, this.out[0], this.out[1], this.out[2], 0.11);
      telemetry.imitated = true;
      throttle = this.out[0];
      steer = this.out[1];
      brake = this.out[2];
    } else {
      a.brain.crashBook.apply(
        proj0.progress,
        proj0.lateral,
        this.input[Math.floor(RAYS / 2)],
        this.out,
      );
      throttle = this.out[0];
      steer = this.out[1];
      brake = this.out[2];
      // Soft centerline assist when learners drift — stops mini-circle death spirals
      const latN = Math.abs(this.input[RAYS + 1]);
      const frontSense = this.input[Math.floor(RAYS / 2)];
      const learningFromCoach = !this.observation || this.observation.elapsed >= 3;
      if (learningFromCoach && (latN > 0.22 || frontSense < 0.42 || this.observation && a.framesAlive % 4 === 0)) {
        this.coachDrive(a, this.out, !this.observation);
        const blend = latN > 0.22 || frontSense < 0.42
          ? Math.min(0.72, 0.28 + latN * 0.55 + (frontSense < 0.4 ? 0.15 : 0))
          : 0;
        telemetry.coachBlend = blend;
        throttle = throttle * (1 - blend) + this.out[0] * blend;
        steer = steer * (1 - blend) + this.out[1] * blend;
        brake = brake * (1 - blend) + this.out[2] * blend;
        a.brain.imitate(this.input, this.out[0], this.out[1], this.out[2], 0.065);
        telemetry.imitated = true;
      }
      // Learners also unstick instead of spinning in place
      if (a.speed < 2.5) {
        throttle = Math.max(throttle, 0.9);
        brake = 0;
        steer *= 0.5;
      }
    }

    const front = this.input[Math.floor(RAYS / 2)];
    const lateral = this.input[RAYS + 1];
    const align = this.input[RAYS + 2];
    // Going straight on open track → kill unnecessary spin
    if (front > 0.55 && Math.abs(lateral) < 0.22 && align > 0.55) {
      steer *= 0.25;
    }
    // Cap steer by speed so slow cars can't doughnut (coaches skip when crawling out)
    if (this.observation || !(a.coach && a.speed < 3)) {
      steer *= steerAuthority(a.speed);
    }
    this.integrate(a, dt, throttle, steer, brake, this.frame, a.brain);
    if (a.laps >= 1) this.finishedLapThisGen = true;
  }

  /** The rival and Watch run the same frozen checkpoint and qualifying start. */
  startPolicyLap(brain: FastBrain, lane = 0, recoverOnContact = false): PolicyLap {
    const state = this.spawn(brain.clone(), lane, 0, false, -3);
    return this.startTimedLap(state, () => {
      this.sense(state, state.brain);
      state.brain.think(this.input, this.out);
      return { throttle: this.out[0], steer: this.out[1], brake: this.out[2] };
    }, recoverOnContact);
  }

  startManualLap(readControls: () => LapControls, lane: number): TimedLap {
    return this.startTimedLap(this.createLapState(lane, -3, 5), readControls, true);
  }

  private startTimedLap<State extends LapState>(
    state: State,
    readControls: () => LapControls,
    recoverOnContact: boolean,
  ): TimedLap<State> {
    const maxTicks = Math.ceil(Math.max(75, this.track.totalLength / 8) / POLICY_STEP_SECONDS);
    let frame = 0;
    let lapTime: number | null = null;
    let crossingTime: number | null = null;
    let done = false;
    return {
      state,
      get done() { return done; },
      get lapTime() { return lapTime; },
      get crossingTime() { return crossingTime; },
      step: () => {
        if (done) return;
        frame += 1;
        const before = state.progress;
        const { x, z } = state;
        const { throttle, steer, brake } = readControls();
        this.integrate(state, POLICY_STEP_SECONDS, throttle, steer * steerAuthority(state.speed), brake, frame,
          null, recoverOnContact);
        state.distanceDriven += Math.hypot(state.x - x, state.z - z);
        const threshold = (state.sectorTimes.length + 1) / 3;
        if (threshold < 1 && before < threshold && state.progress >= threshold && state.progress - before < 0.1) {
          const fraction = (threshold - before) / (state.progress - before);
          state.sectorTimes.push((frame - 1 + fraction) * POLICY_STEP_SECONDS);
        }
        if (state.laps > 0) {
          lapTime = frame * POLICY_STEP_SECONDS;
          const fraction = (1 - before) / (1 - before + state.progress);
          crossingTime = (frame - 1 + fraction) * POLICY_STEP_SECONDS;
          state.sectorTimes.push(crossingTime);
        }
        done = lapTime !== null || !state.alive || frame === maxTicks;
      },
    };
  }

  private integrate(
    a: LapState, dt: number, throttle: number, steer: number, brake: number,
    frame: number, trainingBrain: FastBrain | null, recoverOnContact = false,
  ) {
    const training = trainingBrain !== null;
    const fullLap = !training || this.observation !== null;
    a.lastSteer = steer;
    a.lastThrottle = throttle;
    a.lastBrake = brake;

    const initialSpeed = a.speed;
    const maxSpeed = DRIVE.maxSpeed;
    const speedRatio = a.speed / maxSpeed;
    const power = DRIVE.accel * (0.43 + 0.57 * (1 - speedRatio ** 2));
    const drive = Math.max(DRIVE.minThrottle, throttle) * power;
    const braking = brake ** 1.75 * (DRIVE.accel * DRIVE.brakeMult);
    const drag = DRIVE.accel * DRIVE.drag * (0.4 + speedRatio ** 2);
    const slope = this.track.elevationAcceleration(a.x, a.z, a.yaw, a.progress);
    a.speed = Math.max(0, Math.min(maxSpeed, a.speed + (drive - braking - drag + slope) * dt));
    a.topSpeed = Math.max(a.topSpeed, a.speed);
    a.peakDeceleration = Math.max(a.peakDeceleration, (initialSpeed - a.speed) / dt);

    const front = this.input[Math.floor(RAYS / 2)];
    if (training && !this.observation && front < DRIVE.frontSlow) {
      a.speed = Math.min(a.speed, DRIVE.frontMin + front * DRIVE.frontScale);
    }

    const steerFactor =
      DRIVE.steerBase + DRIVE.steerSpeed * Math.min(1, Math.abs(a.speed) / maxSpeed);
    a.yaw += steer * DRIVE.rotSpeed * steerFactor * dt;
    a.framesAlive += 1;

    const prev = a.progress;
    // Sub-step + swept collision so high-speed cars can't tunnel past barriers.
    // Keep preferProgress fixed during substeps so wrap isn't eaten mid-step.
    const moveDist = Math.abs(a.speed) * dt + DRIVE.accel * dt * dt;
    const subSteps = Math.max(1, Math.min(8, Math.ceil(moveDist / DRIVE.wallStep)));
    const sdt = dt / subSteps;
    for (let s = 0; s < subSteps; s++) {
      const x0 = a.x;
      const z0 = a.z;
      const x1 = a.x + Math.sin(a.yaw) * a.speed * sdt;
      const z1 = a.z + Math.cos(a.yaw) * a.speed * sdt;
      const hit = this.track.resolveMove(x0, z0, x1, z1, prev, a.yaw);
      a.x = hit.x;
      a.z = hit.z;
      if (hit.hit) {
        a.wallContacts += 1;
        if (recoverOnContact) {
          this.slideAlongWall(a, hit, sdt);
          break;
        }
        if (this.observation && training) a.lastContact = this.impactAt(a, hit).contact;
        a.speed = 0;
        a.alive = false;
        a.crashed = true;
        a.progress = hit.progress;
        if (training) {
          trainingBrain.learnFromCrash(this.input, a.lastSteer, hit.progress, hit.lateral);
        }
        this.score(a, hit.progress);
        return;
      }
    }
    const proj = this.track.project(a.x, a.z, prev);
    // Local-window project only — global nearest snaps to parallel ribbons on folds
    const useProg = proj.progress;
    const wrapped = this.track.crossedFinish(prev, useProg);
    const finishCrossing = prev > 0.95 && useProg < 0.05;
    const forward = useProg >= prev - 0.004 || wrapped;

    if (forward) {
      while (a.checkpoint < this.checkpoints.length) {
        const checkpoint = this.checkpoints[a.checkpoint];
        const passed = prev < checkpoint && useProg >= checkpoint;
        const passedOnWrap = fullLap ? finishCrossing && prev < checkpoint : wrapped && checkpoint > 0.85;
        if (!passed && !passedOnWrap) break;
        a.checkpoint += 1;
        a.lastCpFrame = frame;
      }

      const cleared = a.checkpoint >= Math.floor(this.checkpoints.length * 0.85);
      const lapComplete = fullLap ? a.checkpoint === this.checkpoints.length && finishCrossing : cleared || prev > 0.9;
      if (wrapped && lapComplete) {
        a.laps += 1;
        a.checkpoint = 0;
        a.lastCpFrame = frame;
        a.bestProgress += 1;
      }
      a.bestProgress = Math.max(a.bestProgress, a.laps + useProg);
    }

    const centerBonus = 1 - Math.min(1, Math.abs(proj.lateral) / (this.track.width * 0.5));
    a.progress = useProg;
    // Penalize spinning in place (high |steer| without progress gain)
    const spinPenalty = Math.abs(a.lastSteer) > 0.7 && a.speed < 6 ? 0.15 : 0;
    this.score(a, useProg, centerBonus, a.speed, spinPenalty);

    if (!recoverOnContact && frame - a.lastCpFrame > 480) {
      a.alive = false;
      a.crashed = true;
    }
  }

  private impactAt(a: LapState, hit: ReturnType<FastTrack["resolveMove"]>) {
    const { nx: inwardX, nz: inwardZ } = this.track.sampleAtProgress(hit.progress);
    const side = Math.sign(hit.lateral) || 1;
    const nx = inwardX * side;
    const nz = inwardZ * side;
    const vx = Math.sin(a.yaw) * a.speed;
    const vz = Math.cos(a.yaw) * a.speed;
    const impact = Math.max(0, vx * nx + vz * nz);
    return {
      vx, vz, impact,
      contact: { x: hit.x + nx * DRIVE.carHalf, z: hit.z + nz * DRIVE.carHalf,
        nx, nz, strength: Math.min(1, 0.12 + impact / 13) },
    };
  }

  private slideAlongWall(a: LapState, hit: ReturnType<FastTrack["resolveMove"]>, dt: number) {
    const { vx, vz, impact, contact } = this.impactAt(a, hit);
    const { nx, nz } = contact;
    const tangentX = vx - nx * impact;
    const tangentZ = vz - nz * impact;
    const tangentSpeed = Math.hypot(tangentX, tangentZ);
    const forwardDot = tangentX * hit.tx + tangentZ * hit.tz;
    // On steep/head-on hits, deflect toward the forward track tangent so the car never chatters into the wall.
    const headOn = tangentSpeed <= 2.5 || forwardDot < 0;
    const guideX = headOn ? hit.tx * Math.max(4, a.speed * 0.45) : tangentX;
    const guideZ = headOn ? hit.tz * Math.max(4, a.speed * 0.45) : tangentZ;
    const push = Math.max(impact, 1.2);
    const slide = this.track.resolveMove(a.x, a.z,
      a.x + (guideX - nx * push * 0.14) * dt * 0.65,
      a.z + (guideZ - nz * push * 0.14) * dt * 0.65,
      hit.progress, a.yaw);
    a.x = slide.x;
    a.z = slide.z;

    const desired = Math.atan2(guideX - nx * push * 0.24, guideZ - nz * push * 0.24);
    const correction = Math.atan2(Math.sin(desired - a.yaw), Math.cos(desired - a.yaw));
    const maxTurn = headOn ? 0.16 : 0.085;
    a.yaw += Math.max(-maxTurn, Math.min(maxTurn, correction * 0.28));
    a.speed = Math.max(0, tangentSpeed * 0.94 + impact * 0.04);
    a.lastContact = contact;
  }

  private score(a: LapState, progress: number, center = 0.5, speed = 0, spinPenalty = 0) {
    a.score =
      a.laps * 50 +
      a.checkpoint * 1.2 +
      Math.min(0.99, progress) +
      Math.min(a.bestProgress, a.laps + 1) * 0.5 +
      center * 0.25 +
      Math.min(0.2, speed / 100) -
      spinPenalty;
  }

  private updateLeader() {
    let best = -1;
    let idx = 0;
    for (let i = 0; i < this.agents.length; i++) {
      const s = this.agents[i].score;
      if (s > best) {
        best = s;
        idx = i;
      }
    }
    this.leaderIndex = idx;
  }

  /**
   * Visible training step — advances physics one tick for every car.
   * Call several times per render frame for snappy motion.
   */
  liveStep(dt = 1 / 48): {
    generationDone: boolean;
    lapComplete: boolean;
    alive: number;
    leaderIndex: number;
  } {
    if (!this.agents.length) this.resetPopulation(true);
    this.frame += 1;
    if (this.observation) return this.observeStep(this.observation, dt);
    let alive = 0;
    for (const a of this.agents) {
      this.stepAgent(a, dt);
      if (a.alive) alive += 1;
    }
    this.updateLeader();

    const lapComplete = this.finishedLapThisGen;
    if (lapComplete) this.beginValidation();
    this.advanceValidation(8);

    const timedOut = this.frame >= this.maxFrames;
    const extinct = alive === 0;
    // Let a lap-finisher celebrate briefly before breeding
    const generationDone =
      extinct || timedOut || (lapComplete && this.frame > 90 && alive <= Math.max(2, this.population * 0.15));

    if (generationDone) {
      this.finishGeneration();
    }

    return {
      generationDone,
      lapComplete,
      alive,
      leaderIndex: this.leaderIndex,
    };
  }

  private observeStep(session: TrainingSession, dt: number) {
    session.elapsed += dt;
    this.agents.forEach((agent, index) => {
      const driver = session.drivers[index];
      if (!agent.alive && session.elapsed >= driver.restartAt) {
        agent = this.spawn(agent.brain, (index % 5) - 2, index, agent.coach, -3);
        agent.lastCpFrame = this.frame;
        this.agents[index] = agent;
        driver.attempts++;
        driver.lapStarted = session.elapsed - dt;
      }
      const laps = agent.laps;
      const wasAlive = agent.alive;
      this.stepAgent(agent, dt);
      session.record(driver, agent, laps, wasAlive, this.checkpoints.length);
    });
    this.updateLeader();
    this.bestScore = Math.max(this.bestScore, this.agents[this.leaderIndex].score);

    if (session.elapsed >= session.lapWindow * 0.38 && !this.validationAttemptedThisGen) this.startQualification();
    this.advanceValidation(8);
    if (this.champion && !this.paceSearchDone && !this.paceSearch) {
      this.paceBaseline = this.preciseChampionTime;
      this.paceSearch = this.searchForPace();
    }
    this.advancePaceSearch(110);
    if (!this.testedLearner && !this.validation && !this.distillation) {
      const fastest = session.drivers.filter((driver) => !driver.coach && driver.bestTime !== null)
        .sort((a, b) => a.bestTime! - b.bestTime!)[0];
      if (fastest) {
        this.testedLearner = true;
        this.observedCandidate = fastest.id;
        this.validation = this.startPolicyLap(this.agents[fastest.id - 1].brain);
        this.qualificationAttempts++;
      }
    }
    // On difficult edited tracks, give the best observed attempt another coach pass.
    if (!this.champion && !this.validation && !this.distillation && session.elapsed >= session.lapWindow * 1.4) {
      const best = this.agents[this.leaderIndex];
      this.distillation = this.distillPolicy(best.brain.clone(), 6, this.qualificationAttempts);
    }
    return { generationDone: false, lapComplete: session.cleanLaps > 0,
      alive: this.agents.filter((agent) => agent.alive).length, leaderIndex: this.leaderIndex };
  }

  /** Best training progress, with 100% reserved for a validated checkpoint. */
  trainingProgress(): number {
    if (this.champion) return 1;
    let best = 0;
    for (const a of this.agents) {
      best = Math.max(best, a.bestProgress, a.progress);
    }
    return Math.min(0.98, Math.max(0, best));
  }

  get learningPhase(): "swarm" | "imitation" | "validation" {
    return this.distillation ? "imitation" : this.validation ? "validation" : "swarm";
  }

  get validationProgress(): number | null {
    if (this.validation) {
      return this.validation.state.checkpoint === this.checkpoints.length
        ? Math.min(0.99, this.validation.state.bestProgress)
        : this.validation.state.checkpoint / this.checkpoints.length;
    }
    return this.distillation ? Math.min(0.98, (this.imitationSamples - this.distillationStart) / this.distillationTarget) : null;
  }

  /** Track-wide coach examples can train a first candidate while the live cars are still on lap one. */
  startQualification() {
    if (this.champion || this.distillation || this.validation) return;
    this.validationAttemptedThisGen = true;
    this.qualifyingEarly = true;
    this.distillation = this.distillPolicy(FastBrain.centerlineSeed(FAST_INPUTS), 7);
  }

  private beginValidation() {
    if (this.distillation || this.validation || this.validationAttemptedThisGen) return;
    const candidate = this.agents.find((a) => !a.coach && a.laps >= 1) ??
      this.agents.find((a) => a.laps >= 1);
    if (!candidate) return;
    this.validationAttemptedThisGen = true;
    const brain = candidate.coach ? FastBrain.centerlineSeed(FAST_INPUTS) : candidate.brain.clone();
    this.distillation = this.distillPolicy(brain, candidate.coach ? 10 : 8);
  }

  private advanceValidation(steps: number) {
    const distillation = this.distillation;
    if (distillation) {
      for (let i = 0; i < steps * 4; i++) {
        const result = distillation.next();
        if (result.done) {
          this.validation = this.startPolicyLap(result.value);
          this.qualificationAttempts += 1;
          this.distillation = null;
          break;
        }
      }
    }
    const run = this.validation;
    if (!run) return;
    for (let i = 0; i < steps && !run.done; i++) run.step();
    if (!run.done) return;
    this.validation = null;
    const time = run.lapTime;
    if (time === null && this.qualifyingEarly && this.qualificationAttempts < 4) {
      // Let a promising candidate see a new sample order and recover from a failed check.
      this.distillation = this.distillPolicy(run.state.brain, 4, this.qualificationAttempts);
    } else {
      this.qualifyingEarly = false;
    }
    this.considerLap(run, this.observedCandidate);
    this.observedCandidate = null;
  }

  get bestCrossingTime() {
    return Number.isFinite(this.preciseChampionTime) ? this.preciseChampionTime : null;
  }

  get chasingBestTime() {
    return !!this.paceSearch && !this.paceSearchDone;
  }

  private considerLap(run: PolicyLap, driver: number | null) {
    if (run.crossingTime === null || run.lapTime === null || run.state.wallContacts > 0) return;
    if (run.crossingTime >= this.preciseChampionTime) return;
    this.preciseChampionTime = run.crossingTime;
    this.champion = run.state.brain;
    this.championLapTime = run.lapTime;
    this.championDriver = driver;
  }

  private advancePaceSearch(budget: number) {
    if (!this.paceSearch) return;
    for (let i = 0; i < budget; i++) {
      if (!this.paceSearch.next().done) continue;
      this.paceSearch = null;
      this.paceSearchDone = true;
      return;
    }
  }

  private *searchForPace(): Generator<void> {
    const finalists: FastBrain[] = [];
    if (this.incumbent) yield* this.timePaceCandidate(this.incumbent);
    const plans: readonly [LineChoice, number][] = [
      [3, 0], [2, 0], [1, 0], [3, 1], [2, 1], [1, 1],
    ];
    for (const [line, pass] of plans) {
      const brain = FastBrain.centerlineSeed(FAST_INPUTS);
      brain.racingLine = line;
      yield* this.distillPolicy(brain, 6, pass, false);
      yield* this.refineOnPolicy(brain, pass, 3);
      yield* this.timePaceCandidate(brain);
      if (line >= 2 || pass === 0) finalists.push(brain);
    }

    // Optimize the line itself (geometry + resulting speed profile) on lap time, then teach the net to follow it.
    for (const base of [3, 2] as const) {
      const spec = yield* this.optimizeLine(base);
      for (const pass of [0, 1]) {
        const brain = FastBrain.centerlineSeed(FAST_INPUTS);
        brain.racingLine = base;
        brain.lineSpec = spec;
        yield* this.distillPolicy(brain, 6, pass, false);
        yield* this.refineOnPolicy(brain, pass, 3);
        yield* this.timePaceCandidate(brain);
        if (pass === 0) finalists.push(brain);
      }
    }

    for (const candidate of finalists) {
      yield* this.timePaceCandidate(this.adjustPace(candidate, 0.7, -0.22, 1.04));
      yield* this.timePaceCandidate(this.adjustPace(candidate, 0.35, -0.1, 1.12));
    }

    // Only keep changes that produce a quicker complete, collision-free replay.
    const refinements = [
      [0.65, -0.22, 1.02], [0.52, -0.16, 1.06], [0.42, -0.18, 0.98], [0.28, -0.12, 1.1],
      [0.35, -0.06, 1.04], [0.18, -0.22, 1], [0.22, 0, 0.96],
    ] as const;
    for (const [throttle, brake, steer] of refinements) {
      if (this.champion) yield* this.timePaceCandidate(this.adjustPace(this.champion, throttle, brake, steer));
    }

    // Lap-time evolution strategy over every weight: a (1+1)-ES with 1/5-success-rule step size.
    // Fitness is the real crossing time of a collision-free replay, so the search optimizes the
    // actual objective (braking points, apex position, exit throttle) instead of an imitation proxy.
    if (this.champion) yield* this.evolveLapTime(ES_TRIALS);
  }

  /**
   * (1+1)-ES over the racing line's lateral offsets, scored by the analytic lap time of the resulting
   * apex geometry and speed envelope. Thousands of lines are scored without ever running the car.
   */
  private *optimizeLine(base: Exclude<LineChoice, 0>): Generator<void, LineSpec> {
    let seed = 0x2545f491 + base;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    const gauss = () => Math.sqrt(-2 * Math.log(Math.max(1e-9, rand()))) * Math.cos(2 * Math.PI * rand());
    let best: LineSpec = { base, deltas: new Array<number>(LINE_KNOTS).fill(0) };
    let bestTime = new RacingLine(this.track, base, best).estimatedLapTime();
    let sigma = 0.9;
    let wins = 0;
    for (let n = 1; n <= LINE_EVALS; n++) {
      const deltas = best.deltas.slice();
      const width = 1 + Math.floor(rand() * 5);
      const start = Math.floor(rand() * LINE_KNOTS);
      // Perturb a short run of neighbouring knots so the line moves as a smooth bulge, not a spike.
      for (let k = 0; k < width; k++) {
        const index = (start + k) % LINE_KNOTS;
        deltas[index] = Math.max(-6, Math.min(6, deltas[index] + gauss() * sigma));
      }
      const candidate: LineSpec = { base, deltas };
      const time = new RacingLine(this.track, base, candidate).estimatedLapTime();
      if (time < bestTime) {
        bestTime = time;
        best = candidate;
        wins++;
      }
      if (n % 40 === 0) {
        sigma = Math.max(0.08, Math.min(1.4, sigma * (wins / 40 > 0.2 ? 1.3 : 0.75)));
        wins = 0;
        yield;
      }
    }
    return best;
  }

  private *evolveLapTime(trials: number): Generator<void> {
    let seed = 0x9e3779b9;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    const gauss = () => Math.sqrt(-2 * Math.log(Math.max(1e-9, rand()))) * Math.cos(2 * Math.PI * rand());
    let sigma = 0.05;
    let wins = 0;
    let tried = 0;
    for (let n = 0; n < trials; n++) {
      const parent = this.champion!;
      const candidate = parent.clone();
      const density = n % 3 === 0 ? 1 : n % 3 === 1 ? 0.35 : 0.12;
      const layers: readonly [Float32Array, number][] = [
        [candidate.w2, 1], [candidate.b2, 1], [candidate.w1, 0.6], [candidate.b1, 0.6],
      ];
      for (const [arr, gain] of layers) {
        for (let i = 0; i < arr.length; i++) {
          if (rand() < density) arr[i] = Math.max(-2.5, Math.min(2.5, arr[i] + gauss() * sigma * gain));
        }
      }
      const before = this.preciseChampionTime;
      yield* this.timePaceCandidate(candidate, before + 0.02);
      tried++;
      if (this.preciseChampionTime < before) wins++;
      if (tried === 8) {
        sigma = Math.max(0.006, Math.min(0.12, sigma * (wins / tried > 0.2 ? 1.35 : 0.72)));
        tried = 0;
        wins = 0;
      }
    }
  }

  /** On-policy DAgger rollouts: fix real closed-loop corner drift and pre-crash mistakes. */
  private *refineOnPolicy(brain: FastBrain, pass: number, rollouts = 3): Generator<void> {
    const expert = new Float32Array(3);
    const maxTicks = Math.ceil(Math.max(60, this.track.totalLength / 8) / POLICY_STEP_SECONDS);
    for (let r = 0; r < rollouts; r++) {
      const state = this.createLapState(0, -3, 5);
      const recent: { input: Float32Array; target: Float32Array }[] = [];
      const recover = r === 0;
      for (let frame = 1; frame <= maxTicks && state.alive && state.laps === 0; frame++) {
        const prevContacts = state.wallContacts;
        this.sense(state, brain);
        brain.think(this.input, this.out);
        this.teachRacePace(expert, pass);

        const err =
          Math.abs(this.out[0] - expert[0]) +
          Math.abs(this.out[1] - expert[1]) +
          Math.abs(this.out[2] - expert[2]);
        if (err > 0.035 || Math.abs(this.input[RAYS + 1]) > 0.05) {
          brain.imitate(this.input, expert[0], expert[1], expert[2], r === 0 ? 0.085 : 0.06);
          this.imitationSamples += 1;
        }
        if (recent.length >= 12) recent.shift();
        recent.push({ input: new Float32Array(this.input), target: new Float32Array(expert) });

        // Rollout 0 recovers from wall touches so the entire circuit is covered in one pass; later rollouts run pure policy.
        const blend = r === 0 ? 0.2 : 0;
        const t = this.out[0] * (1 - blend) + expert[0] * blend;
        const s = this.out[1] * (1 - blend) + expert[1] * blend;
        const b = this.out[2] * (1 - blend) + expert[2] * blend;
        this.integrate(state, POLICY_STEP_SECONDS, t, s * steerAuthority(state.speed), b, frame, null, recover);

        if (!state.alive || state.wallContacts > prevContacts) {
          for (let rep = 0; rep < 3; rep++) {
            for (const snap of recent) {
              brain.imitate(snap.input, snap.target[0], snap.target[1], snap.target[2], 0.14);
            }
          }
          if (!recover) break;
        }
        yield;
      }
    }
  }

  private adjustPace(brain: FastBrain, throttle: number, brake: number, steer: number) {
    const tuned = brain.clone();
    tuned.b2[0] += throttle;
    tuned.b2[2] += brake;
    for (let i = 1; i < tuned.w2.length; i += tuned.outSize) tuned.w2[i] *= steer;
    tuned.b2[1] *= steer;
    return tuned;
  }

  private *timePaceCandidate(brain: FastBrain, cutoff = Infinity) {
    const lap = this.startPolicyLap(brain);
    while (!lap.done) {
      lap.step();
      // A replay already slower than the cutoff cannot become the champion; stop paying for it.
      if (lap.state.framesAlive * POLICY_STEP_SECONDS > cutoff) break;
      yield;
    }
    const time = lap.state.wallContacts === 0 ? lap.crossingTime : null;
    this.paceTrials++;
    if (time !== null) this.paceCleanTrials++;
    this.paceResults.push({ line: brain.racingLine, time, personalBest: time !== null && time < this.preciseChampionTime,
      sectors: lap.state.sectorTimes.map((time, i, splits) => time - (splits[i - 1] ?? 0)) });
    this.considerLap(lap, null);
  }

  private finishGeneration() {
    this.agents.sort((a, b) => b.score - a.score);
    this.bestScore = Math.max(this.bestScore, this.agents[0].score);
    this.breedNext();
    this.generation += 1;
    this.finishedLapThisGen = false;
    this.validationAttemptedThisGen = false;
    this.leaderIndex = 0;
  }

  /** Yield between samples so the browser can split imitation across frames. */
  private *distillPolicy(brain: FastBrain, epochs: number, pass = 0, showProgress = true): Generator<void, FastBrain> {
    const steps = brain.racingLine ? 440 : 560;
    if (showProgress) {
      this.distillationStart = this.imitationSamples;
      this.distillationTarget = steps * epochs;
    }
    for (let epoch = 0; epoch < epochs; epoch++) {
      for (let step = 0; step < steps; step++) {
        const progress = ((step * 33 + epoch * 37 + pass * 29) % steps) / steps;
        const noiseScale = brain.racingLine ? (step % 3 === 0 ? 0.45 : 0.18) : 0.5;
        const latNoise = (((step * 3 + epoch * 5) % 13) - 6) * noiseScale;
        const yawNoise = (((step * 2 + epoch) % 11) - 5) * (brain.racingLine ? 0.05 : 0.07);
        const s = this.track.sampleAtProgress(progress);
        const line = this.lineFor(brain)?.sample(progress);
        const x = (line?.x ?? s.x) + s.nx * latNoise;
        const z = (line?.z ?? s.z) + s.nz * latNoise;
        const yaw = Math.atan2(s.tx, s.tz) + yawNoise;
        const speed = 5 + ((step + epoch * 4) % (brain.racingLine ? 22 : 21));
        const pose = { x, z, yaw, speed, progress };
        this.sense(pose, brain);
        if (brain.racingLine) this.teachRacePace(this.out, pass);
        else this.coachDrive(pose, this.out, false);
        const lr = brain.racingLine ? (epoch < 2 ? 0.11 : 0.07) : (pass === 0 ? 0.10 : 0.065);
        brain.imitate(this.input, this.out[0], this.out[1], this.out[2], lr);
        this.imitationSamples += 1;
        yield;
      }
    }
    return brain;
  }

  private teachRacePace(out: Float32Array, pass: number) {
    const lateral = this.input[RAYS + 1];
    const bearing = this.input[RAYS + 5];
    const speed = this.input[RAYS];
    const front = this.input[Math.floor(RAYS / 2)];
    const clearance = front < 0.22 ? 1 - (0.22 - front) * 1.4 : 1;
    const exit = Math.abs(bearing) > 0.36 ? 1 - (Math.abs(bearing) - 0.36) * 0.9 : 1;
    const margin = pass % 3 === 1 ? 0.02 : pass % 3 === 2 ? 0.04 : 0;
    const pace = Math.max(0.28, Math.min(this.input[RAYS + 6] - margin, exit, clearance));
    const delta = pace - speed;
    // Clean binary-like F1 throttle/brake switch so the car never drags brakes while on power.
    out[0] = delta >= -0.015 ? 0.995 : Math.max(0.005, 0.92 + delta * 11);
    const steerGain = 1.88 + speed * 0.34;
    out[1] = Math.max(-1, Math.min(1, bearing * steerGain + lateral * 0.38));
    out[2] = delta >= -0.015 ? 0.002 : Math.min(0.995, (-delta - 0.015) * 6.5);
  }

  runGeneration(): { best: number; laps: number; frames: number } {
    if (!this.agents.length) this.resetPopulation(true);
    this.frame = 0;
    this.finishedLapThisGen = false;
    const dt = 1 / 36;

    while (this.frame < this.maxFrames) {
      this.frame += 1;
      let alive = 0;
      let finished = false;
      for (const a of this.agents) {
        this.stepAgent(a, dt);
        if (a.alive) alive += 1;
        if (a.laps >= 1) finished = true;
      }
      if (finished) break;
      if (alive === 0) break;
      if (alive <= 2 && this.frame > 500) break;
    }

    this.beginValidation();
    this.advanceValidation(Infinity);
    const laps = Math.max(...this.agents.map((agent) => agent.laps));
    const frames = this.frame;
    this.finishGeneration();
    return { best: this.bestScore, laps, frames };
  }

  private breedNext() {
    const elites = this.agents.slice(0, Math.max(4, Math.floor(this.population * 0.25)));
    const next: AgentState[] = [];

    // Preserve elite brains + their crash memories untouched
    // Keep analytic coaches every generation
    for (let i = 0; i < Math.min(4, this.population); i++) {
      next.push(this.spawn(FastBrain.centerlineSeed(FAST_INPUTS), (i % 5) - 2, i, true));
    }
    for (let i = 0; i < Math.min(4, elites.length) && next.length < this.population; i++) {
      next.push(this.spawn(elites[i].brain.clone(), (i % 5) - 2, next.length, false));
    }
    for (let i = 0; i < 5 && next.length < this.population; i++) {
      const b = FastBrain.centerlineSeed(FAST_INPUTS);
      if (this.champion) b.crashBook.merge(this.champion.crashBook);
      b.mutate(0.05 + i * 0.03);
      next.push(this.spawn(b, (i % 5) - 2, next.length, false));
    }
    while (next.length < this.population - 2) {
      const p1 = elites[Math.floor(Math.random() * elites.length)].brain;
      const p2 = elites[Math.floor(Math.random() * elites.length)].brain;
      const child = Math.random() < 0.65 ? FastBrain.crossover(p1, p2) : p1.clone();
      child.mutate(0.04 + Math.random() * 0.2);
      next.push(this.spawn(child, (next.length % 5) - 2, next.length, false));
    }
    while (next.length < this.population) {
      const fresh = new FastBrain(FAST_INPUTS, BRAIN_HIDDEN, 3);
      if (this.champion) fresh.crashBook.merge(this.champion.crashBook);
      next.push(this.spawn(fresh, (next.length % 5) - 2, next.length, false));
    }
    this.agents = next;
    this.frame = 0;
  }

  trainUntilLap(maxGens = 60): { generations: number; best: number; ms: number; success: boolean } {
    this.startFresh();
    const t0 = Date.now();
    if (maxGens > 0) {
      this.startQualification();
      while (this.qualifyingEarly) this.advanceValidation(Infinity);
      if (this.champion) return { generations: 1, best: this.bestScore, ms: Date.now() - t0, success: true };
    }
    let best = 0;
    for (let g = 0; g < maxGens; g++) {
      const r = this.runGeneration();
      best = Math.max(best, r.best);
      if (this.champion) {
        return { generations: g + 1, best, ms: Date.now() - t0, success: true };
      }
    }
    return { generations: maxGens, best, ms: Date.now() - t0, success: false };
  }

  turbo(gens: number): { generation: number; bestScore: number; success: boolean } {
    for (let i = 0; i < gens; i++) {
      this.runGeneration();
    }
    return { generation: this.generation, bestScore: this.bestScore, success: this.champion !== null };
  }
}
