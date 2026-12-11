import { FastTrainer, type LapControls, type PolicyLap, type TimedLap } from "./FastTrainer";
import type { FastBrain } from "./FastBrain";
import type { FastTrack } from "./FastTrack";

export type RaceResult = "player" | "rival" | "tie" | "no-finish";

/** Both drivers advance together. The rival retains its center qualifying lane. */
export class Race {
  readonly player: TimedLap;
  readonly rival: PolicyLap;
  result: RaceResult | null = null;

  constructor(track: FastTrack, champion: FastBrain, readControls: () => LapControls) {
    const simulation = new FastTrainer(track);
    this.player = simulation.startManualLap(readControls, -1.6);
    this.rival = simulation.startPolicyLap(champion, 0, true);
  }

  step() {
    if (this.result) return;
    this.player.step();
    this.rival.step();
    this.result = decideRace(this.player, this.rival);
  }
}

export function decideRace(
  player: Pick<TimedLap, "crossingTime" | "done">,
  rival: Pick<TimedLap, "crossingTime" | "done">,
): RaceResult | null {
  if (player.crossingTime !== null && rival.crossingTime !== null) {
    const gap = player.crossingTime - rival.crossingTime;
    return Math.abs(gap) < 0.001 ? "tie" : gap < 0 ? "player" : "rival";
  }
  if (player.crossingTime !== null) return "player";
  if (rival.crossingTime !== null) return "rival";
  if (player.done && rival.done) return "no-finish";
  return null;
}
