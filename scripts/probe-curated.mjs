/**
 * Verify every predestined circuit is clean and trainable.
 */
import { CURATED_CIRCUITS } from "../src/track/curatedTracks.ts";
import { TRACK_WIDTH } from "../src/track/defaultTrack.ts";
import { isCleanLayout } from "../src/track/layoutSanitize.ts";
import { FastTrack } from "../src/sim/FastTrack.ts";
import { FastTrainer } from "../src/sim/FastTrainer.ts";

let ok = 0;
for (const c of CURATED_CIRCUITS) {
  const clean = isCleanLayout(c.points, TRACK_WIDTH);
  const track = new FastTrack(c.points, TRACK_WIDTH);
  const r = new FastTrainer(track, 32, 2800).trainUntilLap(10);
  const pass = clean && r.success;
  console.log(
    `${pass ? "OK" : "FAIL"}  ${c.name} (seed ${c.seed}) clean=${clean} train=${r.success} g=${r.generations} len=${track.totalLength.toFixed(0)}`,
  );
  if (pass) ok++;
}
console.log(`curated ${ok}/${CURATED_CIRCUITS.length}`);
if (ok < CURATED_CIRCUITS.length) process.exit(1);
