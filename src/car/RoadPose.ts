/** Fit the body to the actual front and rear axle contacts in the car's heading. */
export function roadPose(x: number, z: number, yaw: number, sampleHeight: (x: number, z: number) => number) {
  const dx = Math.sin(yaw);
  const dz = Math.cos(yaw);
  const front = 1.25 * 1.05;
  const rear = 1.20 * 1.05;
  const yf = sampleHeight(x + dx * front, z + dz * front);
  const yr = sampleHeight(x - dx * rear, z - dz * rear);
  return { y: (yf * rear + yr * front) / (front + rear), pitch: Math.atan2(yf - yr, front + rear) };
}

/** Damp short changes in axle height the way a sprung chassis does. */
export function settleRoadPose(previousY: number, previousPitch: number, target: { y: number; pitch: number }, dt: number) {
  const follow = dt > 0 ? 1 - Math.exp(-22 * dt) : 1;
  return {
    y: previousY + (target.y - previousY) * follow,
    pitch: previousPitch + (target.pitch - previousPitch) * follow,
  };
}
