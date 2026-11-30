import * as THREE from "three";
import type { Car } from "../car/Car";

export class ChaseCamera {
  camera: THREE.PerspectiveCamera;
  private idealOffset = new THREE.Vector3(0, 4.6, -10.2);
  private idealLook = new THREE.Vector3(0, 1.1, 8.5);
  private currentPos = new THREE.Vector3();
  private currentLook = new THREE.Vector3();
  private initialized = false;
  private shake = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(58, aspect, 0.1, 600);
  }

  reset() {
    this.initialized = false;
    this.shake = 0;
  }

  addShake(amount: number) {
    this.shake = Math.min(1.4, this.shake + amount);
  }

  update(car: Car, dt: number) {
    // Orient chase rig to car yaw + road pitch (car.position.y already = ground)
    const quat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(-car.pitch, car.yaw, 0, "YXZ"),
    );
    const offset = this.idealOffset.clone().applyQuaternion(quat).add(car.position);
    const look = this.idealLook.clone().applyQuaternion(quat).add(car.position);

    // Speed pullback along the road plane (not world XZ)
    const speedPull = Math.min(Math.abs(car.speed) * 0.1, 3.5);
    const back = new THREE.Vector3(0, 0, -1).applyQuaternion(quat).multiplyScalar(speedPull);
    offset.add(back);

    if (!this.initialized) {
      this.currentPos.copy(offset);
      this.currentLook.copy(look);
      this.initialized = true;
    } else {
      // Snappier follow on elevation changes
      const follow = 1 - Math.exp(-9 * dt);
      this.currentPos.lerp(offset, follow);
      this.currentLook.lerp(look, follow);
    }

    if (this.shake > 0) {
      const s = this.shake;
      this.currentPos.x += (Math.random() - 0.5) * 0.45 * s;
      this.currentPos.y += (Math.random() - 0.5) * 0.28 * s;
      this.currentPos.z += (Math.random() - 0.5) * 0.45 * s;
      this.shake = Math.max(0, this.shake - dt * 2.8);
    }

    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }

  setOrbitOverview(center: THREE.Vector3, radius = 95, height = 78) {
    this.camera.position.set(center.x + radius * 0.35, height, center.z + radius * 0.55);
    this.camera.lookAt(center.x, 0, center.z);
    this.initialized = false;
  }
}
