import { FastTrack } from "../src/sim/FastTrack.ts";
import { DRIVE } from "../src/sim/driveParams.ts";
import { FastTrainer } from "../src/sim/FastTrainer.ts";
import { CURATED_CIRCUITS } from "../src/track/curatedTracks.ts";
import { TRACK_WIDTH } from "../src/track/defaultTrack.ts";

function seeded(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}
const ids = process.argv.slice(2).length ? process.argv.slice(2) : ["monza", "montreal", "suzuka"];
for (const id of ids) {
  Math.random = seeded(42);
  const c = CURATED_CIRCUITS.find((x) => x.id === id);
  const track = new FastTrack(c.points, TRACK_WIDTH);
  const t = new FastTrainer(track, 16);
  t.startObservation();
  const t0 = Date.now();
  let ticks = 0;
  while (!t.observationDone && ticks < 200000) { t.liveStep(); ticks++; }
  console.log(id, "done", t.observationDone, "baseline", t.paceBaseline?.toFixed(2), "best", t.bestCrossingTime?.toFixed(3),
    "trials", t.paceTrials, "ms", Date.now() - t0);
  console.log("  first10", t.paceResults.slice(0,13).map(r=>r.line+":"+(r.time?.toFixed(2)??"x")).join(" "), "champLine", t.champion.racingLine, "spec", !!t.champion.lineSpec);
  const lap = t.startPolicyLap(t.champion);
  let minSpeed = 99, sum = 0, n = 0;
  while (!lap.done) { lap.step(); minSpeed = Math.min(minSpeed, lap.state.speed); sum += lap.state.speed; n++; }
  console.log("  dist", lap.state.distanceDriven.toFixed(1), "track", track.totalLength.toFixed(1), "avg", (sum / n).toFixed(2),
    "min", minSpeed.toFixed(2), "top", lap.state.topSpeed.toFixed(2), "contacts", lap.state.wallContacts);
  // Physical floor: full throttle from the rolling start along the same driven distance, no cornering loss.
  let v = 5.4, d = 0, ft = 0;
  while (d < lap.state.distanceDriven) {
    const r = v / DRIVE.maxSpeed;
    v = Math.min(DRIVE.maxSpeed, v + DRIVE.accel * ((0.43 + 0.57 * (1 - r * r)) - DRIVE.drag * (0.4 + r * r)) / 48);
    d += v / 48; ft += 1 / 48;
  }
  console.log("  floor for this path", ft.toFixed(2), "gap", (t.bestCrossingTime - ft).toFixed(3));
}
