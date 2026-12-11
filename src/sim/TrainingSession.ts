import type { AgentState, LapState } from "./FastTrainer";
import { DRIVE } from "./driveParams";

export type DriverRun = {
  id: number;
  coach: boolean;
  attempts: number;
  crashes: number;
  cleanLaps: number;
  bestTime: number | null;
  progress: number;
  lessons: number;
  updates: number;
  lapStarted: number;
  restartAt: number;
};

export type TrainingCrash = NonNullable<LapState["lastContact"]> & {
  driver: number;
  progress: number;
  time: number;
};

export class TrainingSession {
  readonly drivers: DriverRun[];
  readonly lapWindow: number;
  readonly crashes: TrainingCrash[] = [];
  elapsed = 0;
  cleanLaps = 0;
  crashCount = 0;

  constructor(agents: readonly AgentState[], length: number) {
    this.lapWindow = length / (DRIVE.maxSpeed * 0.88) + 2;
    this.drivers = agents.map((agent, index) => ({
      id: index + 1,
      coach: agent.coach,
      attempts: 1,
      crashes: 0,
      cleanLaps: 0,
      bestTime: null,
      progress: 0,
      lessons: 0,
      updates: 0,
      lapStarted: 0,
      restartAt: 0,
    }));
  }

  get showcaseDone() {
    return this.elapsed >= this.lapWindow && (this.cleanLaps > 0 || this.elapsed >= this.lapWindow * 2);
  }

  get progress() {
    return Math.min(1, this.elapsed / this.lapWindow);
  }

  record(run: DriverRun, agent: AgentState, previousLaps: number, previouslyAlive: boolean, checkpoints: number) {
    run.progress = Math.max(run.progress, Math.min(0.99, agent.checkpoint / checkpoints), agent.laps > 0 ? 1 : 0);
    run.lessons = agent.brain.crashBook.lessons.length;
    if (previouslyAlive && agent.telemetry.imitated) run.updates++;
    if (agent.laps > previousLaps) {
      const time = this.elapsed - run.lapStarted;
      run.bestTime = Math.min(run.bestTime ?? Infinity, time);
      run.lapStarted = this.elapsed;
      run.cleanLaps++;
      this.cleanLaps++;
    }
    if (!previouslyAlive || agent.alive) return;
    run.restartAt = this.elapsed + 0.95;
    if (!agent.lastContact) return;
    run.crashes++;
    this.crashCount++;
    this.crashes.push({ ...agent.lastContact, time: this.elapsed, driver: run.id, progress: agent.progress });
    if (this.crashes.length > 64) this.crashes.shift();
  }
}
