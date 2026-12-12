/** Fit the body to the actual front and rear axle contacts in the car's heading. */
export function roadPose(x: number, z: number, yaw: number, sampleHeight: (x: number, z: number) => number) {
  const dx = Math.sin(yaw);
  const dz = Math.cos(yaw);
  const front = 1.25 * 1.18;
  const rear = 1.20 * 1.18;
  const wing = 2.35 * 1.18;
  const yf = sampleHeight(x + dx * front, z + dz * front);
  const yr = sampleHeight(x - dx * rear, z - dz * rear);
  const yc = sampleHeight(x, z);
  const yw = sampleHeight(x + dx * wing, z + dz * wing);
  const axleY = (yf * rear + yr * front) / (front + rear);
  const pitch = Math.atan2(yf - yr, front + rear);
  const slope = (yf - yr) / (front + rear);
  // Lift slightly on sharp concave dips/crests so chassis floor and front wing never clip into asphalt.
  const y = Math.max(axleY, yc - 0.05, yw - slope * wing - 0.042);
  return { y, pitch };
}
