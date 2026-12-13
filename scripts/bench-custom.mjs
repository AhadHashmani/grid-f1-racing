// Bench the observation-mode champion on custom-style layouts (random + hand drawn).
import { FastTrack } from "../src/sim/FastTrack.ts";
import { FastTrainer } from "../src/sim/FastTrainer.ts";
import { RacingLine } from "../src/sim/RacingLine.ts";
import { DEFAULT_CONTROL_POINTS, TRACK_WIDTH, generateRandomTrack } from "../src/track/defaultTrack.ts";
import { isCleanLayout, sanitizeControlPoints } from "../src/track/layoutSanitize.ts";

function seeded(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32); }
const count = Number(process.argv[2] ?? 4);
const layouts = [{ name: "default", pts: DEFAULT_CONTROL_POINTS },
  ...Array.from({ length: count }, (_, i) => ({ name: `random-${i}`, pts: generateRandomTrack(3500 + i) }))];
let total = 0;
for (const { name, pts } of layouts) {
  Math.random = seeded(42);
  const clean = isCleanLayout(pts, TRACK_WIDTH) ? pts : sanitizeControlPoints(pts, TRACK_WIDTH);
  const track = new FastTrack(clean, TRACK_WIDTH);
  const t = new FastTrainer(track, 16);
  t.startObservation();
  let ticks = 0;
  while (!t.observationDone && ticks < 300000) { t.liveStep(); ticks++; }
  const lap = t.startPolicyLap(t.champion);
  while (!lap.done) lap.step();
  const lens = [1, 2, 3, 4, 5].map((c) => {
    const r = new RacingLine(track, c); let L = 0, p = r.sample(0);
    for (let i = 1; i <= 1500; i++) { const q = r.sample(i / 1500); L += Math.hypot(q.x - p.x, q.z - p.z); p = q; }
    return L;
  });
  total += t.bestCrossingTime ?? 99;
  console.log(name, "best", t.bestCrossingTime?.toFixed(3), "line", t.champion.racingLine, "dist", lap.state.distanceDriven.toFixed(1),
    "shortestPreset", Math.min(...lens).toFixed(1), "track", track.totalLength.toFixed(0), "contacts", lap.state.wallContacts);
}
console.log("TOTAL", total.toFixed(3));
