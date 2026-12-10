/**
 * High-speed wall impact stress: ram cars at barriers from near the face.
 * Asserts resolveMove never leaves pose past driveHalf (no tunneling).
 */
import { FastTrack } from "../src/sim/FastTrack.ts";
import { driveHalf, wallFace, DRIVE } from "../src/sim/driveParams.ts";
import { DEFAULT_CONTROL_POINTS, generateRandomTrack } from "../src/track/defaultTrack.ts";

function stress(name, pts) {
  const track = new FastTrack(pts, 14);
  const limit = driveHalf(track.width);
  const face = wallFace(track.width);
  let worst = 0;
  let hits = 0;
  let breaches = 0;
  const samples = track.samples;

  for (let i = 0; i < samples.length; i += 2) {
    const s = samples[i];
    const prefer = s.distance / Math.max(track.totalLength, 1);
    for (const side of [-1, 1]) {
      // Start just inside the driveable limit, then fire outward past the wall
      const startLat = limit - 0.05;
      const x0 = s.x + s.nx * side * startLat;
      const z0 = s.z + s.nz * side * startLat;
      for (const speed of [DRIVE.maxSpeed, 35, 60, 120]) {
        for (const dt of [1 / 48, 1 / 30, 1 / 15, 1 / 8]) {
          const dist = speed * dt;
          const x1 = x0 + s.nx * side * dist;
          const z1 = z0 + s.nz * side * dist;
          // Also try substepped like the sim
          let x = x0;
          let z = z0;
          const subs = Math.max(1, Math.min(8, Math.ceil(dist / DRIVE.wallStep)));
          const sdt = dt / subs;
          let hitAny = false;
          let breachAny = false;
          for (let step = 0; step < subs; step++) {
            const nx = x + s.nx * side * speed * sdt;
            const nz = z + s.nz * side * speed * sdt;
            const yaw = Math.atan2(s.nx * side, s.nz * side);
            const hit = track.resolveMove(x, z, nx, nz, prefer, yaw);
            x = hit.x;
            z = hit.z;
            if (hit.hit) hitAny = true;
            if (hit.breach) breachAny = true;
            if (hit.hit) break;
          }
          const pose = track.project(x, z, prefer);
          const poseOver = Math.abs(pose.lateral) - limit;
          if (poseOver > worst) worst = poseOver;
          if (hitAny) hits++;
          if (breachAny) breaches++;
          // Clamped pose must stay within driveHalf (+tiny epsilon)
          if (poseOver > 0.08) {
            console.log(
              `FAIL ${name} i=${i} side=${side} speed=${speed} dt=${dt.toFixed(4)} poseOver=${poseOver.toFixed(4)} lat=${pose.lateral.toFixed(3)} face=${face}`,
            );
            return false;
          }
        }
      }
    }
  }
  console.log(
    `${name}: worstPoseOver=${worst.toFixed(4)} hits=${hits} breaches=${breaches} ${worst <= 0.08 ? "OK" : "FAIL"}`,
  );
  return worst <= 0.08;
}

let ok = stress("default", DEFAULT_CONTROL_POINTS);
for (let i = 0; i < 8; i++) {
  ok = stress(`random-${i}`, generateRandomTrack(3200 + i)) && ok;
}
if (!ok) process.exit(1);
console.log("tunnel stress passed");
