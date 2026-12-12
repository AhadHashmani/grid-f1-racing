import { RACING_LINE_NAMES } from "../sim/RacingLine";
import { FastBrain, PACE_REGIONS } from "../sim/FastBrain";
import { FastTrack } from "../sim/FastTrack";
import { FAST_INPUTS, FastTrainer } from "../sim/FastTrainer";
import { BRAIN_HIDDEN } from "../sim/driveParams";
import type { ElevationProfile } from "../track/elevation";
import type { ControlPoint } from "../track/Track";

// A lap qualified under the prior physics must earn a new checkpoint on this build.
const SAVE_KEY = "grid-f1-policy-v5";
const PREVIOUS_SAVE_KEY = "grid-f1-policy-v4";

type ChampionSave = {
  brain: ReturnType<FastBrain["toJSON"]>;
  generation: number;
  bestScore: number;
  lapTime: number;
};

function validWeights(data: unknown, length: number): boolean {
  return Array.isArray(data) && data.length === length && data.every(Number.isFinite);
}

export class Trainer {
  generation = 1;
  bestScore = 0;
  bestLapTime: number | null = null;
  trackHash = "";
  champion: FastBrain | null = null;
  fast: FastTrainer | null = null;
  playbackSpeed: 4 | 8 = 4;

  setTrackHash(hash: string) {
    if (hash === this.trackHash) return;
    this.trackHash = hash;
    this.generation = 1;
    this.bestScore = 0;
    this.bestLapTime = null;
    this.champion = null;
    this.fast = null;
  }

  startForCurrentTrack(points: ControlPoint[], width: number, hash: string, forceFresh = false, elevation: ElevationProfile | null = null, observe = false) {
    this.setTrackHash(hash);
    if (forceFresh && !observe) {
      try {
        localStorage.removeItem(this.saveKey);
      } catch {
        // Private or restricted sessions can still train and race in memory.
      }
    }
    const saved = forceFresh && !observe ? null : this.peekSave();
    const fast = new FastTrainer(new FastTrack(points, width, elevation));
    this.fast = fast;
    if (saved && (this.bestLapTime === null || saved.lapTime <= this.bestLapTime)) this.restore(saved);
    if (observe) {
      // Previous builds can seed the search, but must earn a clean lap again.
      const previous = this.peekSave(`${PREVIOUS_SAVE_KEY}:${this.trackHash}`);
      const incumbent = this.champion ?? (previous ? FastBrain.fromJSON(previous.brain) : null);
      fast.startObservation(incumbent);
      this.generation = 1;
      this.bestScore = 0;
      return;
    }
    if (!forceFresh && this.champion) {
      fast.champion = this.champion;
      fast.championLapTime = this.bestLapTime;
      fast.generation = this.generation;
      fast.bestScore = this.bestScore;
      fast.resetPopulation(true);
    } else {
      fast.startFresh();
      fast.startQualification();
      this.syncStats();
    }
  }

  private get saveKey() {
    return `${SAVE_KEY}:${this.trackHash}`;
  }

  private peekSave(key = this.saveKey): ChampionSave | null {
    if (!this.trackHash) return null;
    try {
      const raw = localStorage.getItem(key);
      const saved = raw ? JSON.parse(raw) as ChampionSave : null;
      if (!saved || !Number.isInteger(saved.generation) || saved.generation < 1 ||
          !Number.isFinite(saved.bestScore) || !Number.isFinite(saved.lapTime) || saved.lapTime <= 0) return null;
      const brain = saved.brain;
      if (brain?.inSize !== FAST_INPUTS || brain.hidden !== BRAIN_HIDDEN || brain.outSize !== 3 ||
          !validWeights(brain.w1, FAST_INPUTS * BRAIN_HIDDEN) || !validWeights(brain.b1, BRAIN_HIDDEN) ||
          !validWeights(brain.w2, BRAIN_HIDDEN * 3) || !validWeights(brain.b2, 3)) return null;
      if (brain.racingLine !== undefined && (!Number.isInteger(brain.racingLine) || !RACING_LINE_NAMES[brain.racingLine])) return null;
      if (brain.paceWeights != null && !validWeights(brain.paceWeights, PACE_REGIONS * 3)) return null;
      if (!Array.isArray(brain.crashBook) || brain.crashBook.some((lesson) => !lesson ||
          !Number.isInteger(lesson.progressBin) || (lesson.side !== -1 && lesson.side !== 1) ||
          !Number.isFinite(lesson.front) || !Number.isFinite(lesson.steer) || !Number.isFinite(lesson.brake))) return null;
      return saved;
    } catch {
      return null;
    }
  }

  /** Advance the visible swarm and report the first validated policy for the current circuit. */
  liveStep(steps = 4, deadline = Infinity, minimumSteps = 1) {
    const fast = this.fast;
    let generationDone = false;
    const previousTime = this.bestLapTime;
    let stepped = 0;
    if (fast) {
      const alreadyObserved = fast.observationDone;
      while (stepped < steps && !generationDone && !fast.observationDone &&
          (stepped < minimumSteps || performance.now() < deadline)) {
        generationDone = fast.liveStep().generationDone;
        stepped++;
      }
      this.syncStats();
      if (fast.observationDone && !alreadyObserved) this.persist(true);
      else if (!fast.observation && this.bestLapTime !== previousTime) this.persist();
    }
    return {
      generation: this.generation,
      stepped,
      generationDone,
      justValidated: previousTime === null && this.bestLapTime !== null,
    };
  }

  trainingProgress(): number {
    if (this.fast?.observation) return this.fast.observationDone ? 1 : Math.min(0.99, this.fast.observation.progress);
    if (this.champion || this.hasSavedChampion()) return 1;
    return this.fast?.trainingProgress() ?? 0;
  }

  get validationProgress(): number | null {
    return this.fast?.validationProgress ?? null;
  }

  private syncStats() {
    if (!this.fast) return;
    this.generation = this.fast.generation;
    this.bestScore = this.fast.bestScore;
    if (this.fast.observation && !this.fast.observationDone) return;
    this.bestLapTime = this.fast.championLapTime;
    this.champion = this.fast.champion;
  }

  private persist(replace = false) {
    if (!this.trackHash || !this.champion || this.bestLapTime === null) return;
    const saved = this.peekSave();
    if (!replace && saved && saved.lapTime <= this.bestLapTime) return;
    const payload: ChampionSave = {
      brain: this.champion.toJSON(),
      generation: this.generation,
      bestScore: this.bestScore,
      lapTime: this.bestLapTime,
    };
    try {
      localStorage.setItem(this.saveKey, JSON.stringify(payload));
    } catch {
      // A full or unavailable store must not interrupt the training loop.
    }
  }

  private restore(saved: ChampionSave): FastBrain {
    this.champion = FastBrain.fromJSON(saved.brain);
    this.generation = saved.generation;
    this.bestScore = saved.bestScore;
    this.bestLapTime = saved.lapTime;
    return this.champion;
  }

  loadChampionBrain(): FastBrain | null {
    const saved = this.peekSave();
    return saved ? this.restore(saved) : null;
  }

  hasSavedChampion(): boolean {
    return this.peekSave() !== null;
  }

  getAliveCount(): number {
    return this.fast?.agents.filter((a) => a.alive).length ?? 0;
  }
}
