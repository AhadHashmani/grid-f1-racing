import type { AgentState, LapState } from "./FastTrainer";
import { DRIVE } from "./driveParams";

export const MAX_PRACTICE_LAPS = 3;

export type DriverRun = {
  id: number;
  coach: boolean;
  attempts: number;
  crashes: number;
  cleanLaps: number;
  bestTime: number | null;
  lapTimeTotal: number;
  topSpeed: number;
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
  readonly sectorCrashes = [0, 0, 0];

  constructor(agents: readonly AgentState[], length: number) {
    this.lapWindow = length / (DRIVE.maxSpeed * 0.88) + 2;
    this.drivers = agents.map((agent, index) => ({
      id: index + 1,
      coach: agent.coach,
      attempts: 1,
      crashes: 0,
      cleanLaps: 0,
      bestTime: null,
      lapTimeTotal: 0,
      topSpeed: 0,
      progress: 0,
      lessons: 0,
      updates: 0,
      lapStarted: 0,
      restartAt: 0,
    }));
  }

  get timeLimit() {
    return this.lapWindow * MAX_PRACTICE_LAPS;
  }

  get expired() {
    return this.elapsed >= this.timeLimit;
  }

  get showcaseDone() {
    return this.elapsed >= this.lapWindow &&
      (this.drivers.some((driver) => driver.cleanLaps >= 2) || this.elapsed >= this.lapWindow * 2);
  }

  get progress() {
    return Math.min(1, this.elapsed / this.timeLimit);
  }

  record(run: DriverRun, agent: AgentState, previousLaps: number, previouslyAlive: boolean, checkpoints: number) {
    run.progress = Math.max(run.progress, Math.min(0.99, agent.checkpoint / checkpoints), agent.laps > 0 ? 1 : 0);
    run.topSpeed = Math.max(run.topSpeed, agent.topSpeed);
    run.lessons = agent.brain.crashBook.lessons.length;
    if (previouslyAlive && agent.telemetry.imitated) run.updates++;
    if (agent.laps > previousLaps) {
      const time = this.elapsed - run.lapStarted;
      run.lapTimeTotal += time;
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
    this.sectorCrashes[Math.min(2, Math.floor(agent.progress * 3))]++;
    this.crashes.push({ ...agent.lastContact, time: this.elapsed, driver: run.id, progress: agent.progress });
    if (this.crashes.length > 64) this.crashes.shift();
  }
}
