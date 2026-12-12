import * as THREE from "three";
import { DRIVE } from "../sim/driveParams";

/** Current sensor readings in a single line-segment draw. */
export class SensorRays {
  readonly group = new THREE.Group();
  private readonly positions: THREE.BufferAttribute;
  private readonly colors: THREE.BufferAttribute;
  private readonly color = new THREE.Color();
  private readonly rayCount: number;

  constructor(rayCount = DRIVE.rayCount) {
    this.rayCount = rayCount;
    this.positions = new THREE.BufferAttribute(new Float32Array(rayCount * 6), 3).setUsage(THREE.DynamicDrawUsage);
    this.colors = new THREE.BufferAttribute(new Float32Array(rayCount * 6), 3).setUsage(THREE.DynamicDrawUsage);
    const geometry = new THREE.BufferGeometry().setAttribute("position", this.positions).setAttribute("color", this.colors);
    const mesh = new THREE.LineSegments(geometry,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.78, depthWrite: false }));
    mesh.frustumCulled = false;
    this.group.add(mesh);
    this.group.visible = false;
  }

  setVisible(visible: boolean) { this.group.visible = visible; }

  update(x: number, y: number, z: number, yaw: number, distances: ArrayLike<number>,
    heightAt: (x: number, z: number) => number) {
    for (let i = 0; i < this.rayCount; i++) {
      const angle = yaw + DRIVE.raySpread * (0.5 - i / (this.rayCount - 1));
      const distance = distances[i] ?? 0;
      const len = 0.45 + distance * (DRIVE.rayRange - 0.45);
      const endX = x + Math.sin(angle) * len;
      const endZ = z + Math.cos(angle) * len;
      this.positions.setXYZ(i * 2, x, y, z);
      this.positions.setXYZ(i * 2 + 1, endX, heightAt(endX, endZ), endZ);
      const { r, g, b } = this.color.setHex(distance < 0.22 ? 0xff6154 : distance < 0.45 ? 0xf3bd6e : 0x7fe1d1);
      this.colors.setXYZ(i * 2, r, g, b);
      this.colors.setXYZ(i * 2 + 1, r, g, b);
    }
    this.positions.needsUpdate = true;
    this.colors.needsUpdate = true;
  }
}
