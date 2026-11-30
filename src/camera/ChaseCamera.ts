import * as THREE from "three";
import type { Car } from "../car/Car";

export class ChaseCamera {
  camera: THREE.PerspectiveCamera;
  private idealOffset = new THREE.Vector3(0, 5.4, -11.2);
  private idealLook = new THREE.Vector3(0, 1.35, 9);
  private currentPos = new THREE.Vector3();
  private currentLook = new THREE.Vector3();
  private initialized = false;
  private shake = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.1, 600);
  }

  reset() {
    this.initialized = false;
    this.shake = 0;
  }

  addShake(amount: number) {
    this.shake = Math.min(1.4, this.shake + amount);
  }

  update(car: Car, dt: number) {
    const quat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(-car.pitch * 0.85, car.yaw, 0, "YXZ"),
    );
    const heightBoost = car.groundY;
    const offset = this.idealOffset.clone().applyQuaternion(quat).add(car.position);
    offset.y += heightBoost + Math.abs(car.pitch) * 2.2;
    const look = this.idealLook.clone().applyQuaternion(quat).add(car.position);
    look.y += heightBoost + 0.5 - car.pitch * 2.5;

    // Speed-based camera pullback
    const speedPull = Math.min(Math.abs(car.speed) * 0.12, 4);
    offset.addScaledVector(new THREE.Vector3(Math.sin(car.yaw), 0, Math.cos(car.yaw)), -speedPull);

    if (!this.initialized) {
      this.currentPos.copy(offset);
      this.currentLook.copy(look);
      this.initialized = true;
    } else {
      const follow = 1 - Math.exp(-6 * dt);
      this.currentPos.lerp(offset, follow);
      this.currentLook.lerp(look, follow);
    }

    if (this.shake > 0) {
      const s = this.shake;
      this.currentPos.x += (Math.random() - 0.5) * 0.55 * s;
      this.currentPos.y += (Math.random() - 0.5) * 0.35 * s;
      this.currentPos.z += (Math.random() - 0.5) * 0.55 * s;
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
