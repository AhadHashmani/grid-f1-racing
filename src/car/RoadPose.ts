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
