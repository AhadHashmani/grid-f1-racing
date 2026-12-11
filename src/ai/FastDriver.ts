import * as THREE from "three";
import { DRIVE } from "../sim/driveParams";
import type { FastTrack } from "../sim/FastTrack";
import type { Track } from "../track/Track";

/** Sense-only helper for drawing leader rays during training. */
export function senseForDisplay(
  x: number,
  z: number,
  yaw: number,
  speed: number,
  track: Track,
  outDistances: Float32Array,
  fastTrack?: FastTrack | null,
): void {
  const rays = DRIVE.rayCount;
  for (let i = 0; i < rays; i++) {
    const t = i / (rays - 1);
    const rel = DRIVE.raySpread / 2 - DRIVE.raySpread * t;
    const ang = yaw + rel;
    if (fastTrack) {
      outDistances[i] = fastTrack.raycast(
        x,
        z,
        Math.sin(ang),
        Math.cos(ang),
        DRIVE.rayRange,
      );
    } else {
      outDistances[i] = track.raycast(
        new THREE.Vector3(x, 0.35, z),
        new THREE.Vector3(Math.sin(ang), 0, Math.cos(ang)),
        DRIVE.rayRange,
      );
    }
  }
  void speed;
}
