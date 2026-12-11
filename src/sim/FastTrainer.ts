import { FastBrain } from "./FastBrain";
import { FastTrack } from "./FastTrack";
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
};

const RAYS = DRIVE.rayCount;
export const FAST_INPUTS = senseInputSize();
export const POLICY_STEP_SECONDS = 1 / 48;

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
  private out = new Float32Array(3);
  private input = new Float32Array(FAST_INPUTS);
  private finishedLapThisGen = false;
  private validationAttemptedThisGen = false;
  private distillation: Generator<void, FastBrain> | null = null;
  private validation: PolicyLap | null = null;

  constructor(track: FastTrack, population = 32, maxFrames = 2800) {
    this.track = track;
    this.population = population;
    this.maxFrames = maxFrames;
    const n = Math.max(28, Math.round(track.totalLength / 9));
    this.checkpoints = [];
    for (let i = 1; i <= n; i++) this.checkpoints.push(i / (n + 1));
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

  private spawn(brain: FastBrain, lane: number, gridIndex = 0, coach = false, along = gridIndex % 4): AgentState {
    const lap = this.createLapState(lane, along, 5 + (gridIndex % 3));
    return {
      ...lap, brain, coach,
      telemetry: {
        x: lap.x, z: lap.z, yaw: lap.yaw, progress: lap.progress,
        input: new Float32Array(FAST_INPUTS),
        hidden: new Float32Array(brain.hidden),
        raw: new Float32Array(3),
        coachBlend: 0,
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
  private coachDrive(a: AgentState, out: Float32Array, magnet = true) {
    const front = this.input[Math.floor(RAYS / 2)];
    const lateral = this.input[RAYS + 1];
    const absLat = Math.abs(lateral);

    let look = Math.max(5.5, Math.min(20, 5.5 + a.speed * 0.5));
    if (front < 0.5) look *= 0.42;
    if (absLat > 0.35) look = Math.min(look, 6.5);
    // Peek at curvature: if next sample turns hard, shorten look-ahead
    const peek = this.track.sampleAtProgress(
      a.progress + 12 / Math.max(this.track.totalLength, 1),
    );
    const here = this.track.sampleAtProgress(a.progress);
    const turnDot = here.tx * peek.tx + here.tz * peek.tz;
    if (turnDot < 0.82) look = Math.min(look, 8);

    const target = this.track.sampleAtProgress(a.progress + look / Math.max(this.track.totalLength, 1));
    const dx = target.x - a.x;
    const dz = target.z - a.z;
    const desired = Math.atan2(dx, dz);
    let err = desired - a.yaw;
    while (err > Math.PI) err -= Math.PI * 2;
    while (err < -Math.PI) err += Math.PI * 2;

    let steer = err * 1.65 - lateral * 1.05;
    if (steer > 1) steer = 1;
    if (steer < -1) steer = -1;

    let brake = 0.04;
    let throttle = 0.9;
    if (front < 0.28) {
      brake = 0.88;
      throttle = 0.18;
    } else if (front < 0.42 || Math.abs(err) > 0.6 || turnDot < 0.75) {
      brake = 0.35;
      throttle = 0.48;
    } else if (front < 0.55 || Math.abs(err) > 0.35) {
      brake = 0.18;
      throttle = 0.7;
    }
    if (a.speed < 3.5) {
      throttle = 1;
      brake = 0;
    }

    out[0] = throttle;
    out[1] = steer;
    out[2] = brake;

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
    this.resetPopulation(true);
  }

  private sense(a: AgentState) {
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
    this.input[RAYS + 1] = Math.max(-1, Math.min(1, proj.lateral / (this.track.width * 0.5)));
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

    let throttle: number;
    let steer: number;
    let brake: number;

    if (a.coach) {
      // Teacher drives; NN imitates so a usable champion brain emerges
      this.coachDrive(a, this.out, true);
      a.brain.imitate(this.input, this.out[0], this.out[1], this.out[2], 0.11);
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
      if (latN > 0.22 || frontSense < 0.42) {
        this.coachDrive(a, this.out, true);
        const blend = Math.min(0.72, 0.28 + latN * 0.55 + (frontSense < 0.4 ? 0.15 : 0));
        telemetry.coachBlend = blend;
        throttle = throttle * (1 - blend) + this.out[0] * blend;
        steer = steer * (1 - blend) + this.out[1] * blend;
        brake = brake * (1 - blend) + this.out[2] * blend;
        a.brain.imitate(this.input, this.out[0], this.out[1], this.out[2], 0.065);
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
    if (!(a.coach && a.speed < 3)) {
      steer *= steerAuthority(a.speed);
    }
    this.integrate(a, dt, throttle, steer, brake, this.frame, a.brain);
    if (a.laps >= 1) this.finishedLapThisGen = true;
  }

  /** The rival and Watch run the same frozen checkpoint and qualifying start. */
  startPolicyLap(brain: FastBrain, lane = 0, recoverOnContact = false): PolicyLap {
    const state = this.spawn(brain.clone(), lane, 0, false, -3);
    return this.startTimedLap(state, () => {
      this.sense(state);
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
        const { throttle, steer, brake } = readControls();
        this.integrate(state, POLICY_STEP_SECONDS, throttle, steer * steerAuthority(state.speed), brake, frame,
          null, recoverOnContact);
        if (state.laps > 0) {
          lapTime = frame * POLICY_STEP_SECONDS;
          const fraction = (1 - before) / (1 - before + state.progress);
          crossingTime = (frame - 1 + fraction) * POLICY_STEP_SECONDS;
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
    a.lastSteer = steer;
    a.lastThrottle = throttle;
    a.lastBrake = brake;

    const accel = DRIVE.accel;
    const maxSpeed = DRIVE.maxSpeed;
    if (brake > DRIVE.brakeThresh && throttle < DRIVE.throttleThresh) {
      a.speed = Math.max(0, a.speed - accel * DRIVE.brakeMult * dt);
    } else {
      a.speed += accel * Math.max(DRIVE.minThrottle, throttle) * dt;
      a.speed = Math.min(maxSpeed, a.speed);
      a.speed = Math.max(0, a.speed - accel * DRIVE.drag * dt);
    }

    const front = this.input[Math.floor(RAYS / 2)];
    if (training && front < DRIVE.frontSlow) {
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
        const passedOnWrap = training ? wrapped && checkpoint > 0.85 : finishCrossing && prev < checkpoint;
        if (!passed && !passedOnWrap) break;
        a.checkpoint += 1;
        a.lastCpFrame = frame;
      }

      const cleared = a.checkpoint >= Math.floor(this.checkpoints.length * 0.85);
      const lapComplete = training
        ? cleared || prev > 0.9
        : a.checkpoint === this.checkpoints.length && finishCrossing;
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

    if (frame - a.lastCpFrame > 480) {
      a.alive = false;
      a.crashed = true;
    }
  }

  private slideAlongWall(a: LapState, hit: ReturnType<FastTrack["resolveMove"]>, dt: number) {
    const { nx: inwardX, nz: inwardZ } = this.track.sampleAtProgress(hit.progress);
    const side = Math.sign(hit.lateral) || 1;
    const nx = inwardX * side;
    const nz = inwardZ * side;
    const vx = Math.sin(a.yaw) * a.speed;
    const vz = Math.cos(a.yaw) * a.speed;
    const impact = Math.max(0, vx * nx + vz * nz);
    const tangentX = vx - nx * impact;
    const tangentZ = vz - nz * impact;
    const slide = this.track.resolveMove(a.x, a.z,
      a.x + (tangentX - nx * impact * 0.08) * dt * 0.65,
      a.z + (tangentZ - nz * impact * 0.08) * dt * 0.65,
      hit.progress, a.yaw);
    a.x = slide.x;
    a.z = slide.z;

    const desired = Math.atan2(tangentX - nx * impact * 0.15, tangentZ - nz * impact * 0.15);
    const correction = Math.atan2(Math.sin(desired - a.yaw), Math.cos(desired - a.yaw));
    a.yaw += Math.max(-0.075, Math.min(0.075, correction * 0.22));
    a.speed = Math.max(0, Math.hypot(tangentX, tangentZ) * 0.94 + impact * 0.04);
    a.lastContact = {
      x: hit.x + nx * DRIVE.carHalf,
      z: hit.z + nz * DRIVE.carHalf,
      nx, nz,
      strength: Math.min(1, 0.12 + impact / 13),
    };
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
    return this.validation?.state.bestProgress ?? (this.distillation ? 0 : null);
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
    if (time !== null && (this.championLapTime === null || time < this.championLapTime)) {
      this.champion = run.state.brain;
      this.championLapTime = time;
    }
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
  private *distillPolicy(brain: FastBrain, epochs: number): Generator<void, FastBrain> {
    const total = Math.max(this.track.totalLength, 1);
    const steps = 560;
    for (let epoch = 0; epoch < epochs; epoch++) {
      for (let step = 0; step < steps; step++) {
        const progress = ((step + epoch * 37) % steps) / steps;
        const latNoise = (((step * 3 + epoch * 5) % 13) - 6) * 0.5;
        const yawNoise = (((step * 2 + epoch) % 11) - 5) * 0.07;
        const s = this.track.sampleAtProgress(progress);
        const x = s.x + s.nx * latNoise;
        const z = s.z + s.nz * latNoise;
        const yaw = Math.atan2(s.tx, s.tz) + yawNoise;
        const speed = 5 + ((step + epoch * 4) % 12);
        // Sense into this.input
        for (let i = 0; i < RAYS; i++) {
          const t = i / (RAYS - 1);
          const rel = DRIVE.raySpread / 2 - DRIVE.raySpread * t;
          const ang = yaw + rel;
          this.input[i] = this.track.raycast(
            x,
            z,
            Math.sin(ang),
            Math.cos(ang),
            DRIVE.rayRange,
            progress,
          );
        }
        const proj = this.track.project(x, z, progress);
        this.input[RAYS] = Math.min(1, speed / DRIVE.maxSpeed);
        this.input[RAYS + 1] = Math.max(-1, Math.min(1, proj.lateral / (this.track.width * 0.5)));
        this.input[RAYS + 2] = Math.sin(yaw) * proj.tx + Math.cos(yaw) * proj.tz;
        const here = this.track.sampleAtProgress(progress);
        const ahead = this.track.sampleAtProgress(progress + 12 / total);
        let turn = Math.atan2(ahead.tx, ahead.tz) - Math.atan2(here.tx, here.tz);
        while (turn > Math.PI) turn -= Math.PI * 2;
        while (turn < -Math.PI) turn += Math.PI * 2;
        this.input[RAYS + 3] = Math.max(-1, Math.min(1, turn * 1.8));
        this.input[RAYS + 4] = Math.max(-1, Math.min(1, this.input[0] - this.input[RAYS - 1]));

        const front = this.input[Math.floor(RAYS / 2)];
        const lateral = this.input[RAYS + 1];
        let look = Math.max(6, Math.min(16, 6 + speed * 0.4));
        if (front < 0.5) look *= 0.45;
        if (Math.abs(lateral) > 0.4) look = Math.min(look, 7);
        const target = this.track.sampleAtProgress(progress + look / total);
        const dx = target.x - x;
        const dz = target.z - z;
        let err = Math.atan2(dx, dz) - yaw;
        while (err > Math.PI) err -= Math.PI * 2;
        while (err < -Math.PI) err += Math.PI * 2;
        let steer = err * 1.65 - lateral * 1.05;
        if (steer > 1) steer = 1;
        if (steer < -1) steer = -1;
        const brake =
          front < 0.28 ? 0.88 : front < 0.42 || Math.abs(err) > 0.65 ? 0.38 : Math.abs(err) > 0.35 ? 0.16 : 0.04;
        const throttle =
          front < 0.28 ? 0.18 : Math.abs(err) > 0.65 ? 0.5 : Math.abs(err) > 0.35 ? 0.72 : 0.92;
        brain.imitate(this.input, throttle, steer, brake, 0.12);
        yield;
      }
    }
    return brain;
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
