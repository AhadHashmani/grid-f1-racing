/**
 * Verify every preset has a clear geometry and a qualifying policy lap.
 */
import { CURATED_CIRCUITS } from "../src/track/curatedTracks.ts";
import { TRACK_WIDTH } from "../src/track/defaultTrack.ts";
import { isCleanLayout } from "../src/track/layoutSanitize.ts";
import { FastTrack } from "../src/sim/FastTrack.ts";
import { FastTrainer } from "../src/sim/FastTrainer.ts";
import { elevationForCircuit, fitElevationToLength } from "../src/track/elevation.ts";

let ok = 0;
for (const c of CURATED_CIRCUITS) {
  let seed = c.seed;
  Math.random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const clean = isCleanLayout(c.points, TRACK_WIDTH);
  const planar = new FastTrack(c.points, TRACK_WIDTH);
  const profile = fitElevationToLength(elevationForCircuit(c.id), planar.totalLength);
  const track = new FastTrack(c.points, TRACK_WIDTH, profile);
  const r = new FastTrainer(track, 32, 2800).trainUntilLap(10);
  const pass = clean && r.success;
  console.log(
    `${pass ? "OK" : "FAIL"}  ${c.name} (seed ${c.seed}) clean=${clean} qualified=${r.success} generations=${r.generations} length=${track.totalLength.toFixed(0)}`,
  );
  if (pass) ok++;
}
console.log(`curated ${ok}/${CURATED_CIRCUITS.length}`);
if (ok < CURATED_CIRCUITS.length) process.exit(1);
