import * as THREE from "three";
import type { Car } from "../car/Car";

export type CameraStyle = "chase" | "cockpit" | "swarm";

export class ChaseCamera {
  camera: THREE.PerspectiveCamera;
  style: CameraStyle = "chase";
  private chaseOffset = new THREE.Vector3(0, 4.6, -10.2);
  private chaseLook = new THREE.Vector3(0, 1.1, 8.5);
  private swarmOffset = new THREE.Vector3(0, 16, -19);
  private swarmLook = new THREE.Vector3(0, 0.6, 7);
  /** Low hood / halo cam — first-person-ish over the nose */
  private cockpitOffset = new THREE.Vector3(0, 1.45, 0.9);
  private cockpitLook = new THREE.Vector3(0, 0.9, 16);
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

  setStyle(style: CameraStyle) {
    if (this.style === style) return;
    this.style = style;
    this.initialized = false;
    this.camera.fov = style === "cockpit" ? 72 : 58;
    this.camera.updateProjectionMatrix();
  }

  addShake(amount: number) {
    this.shake = Math.min(1.4, this.shake + amount);
  }

  update(car: Car, dt: number) {
    const quat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(this.style === "swarm" ? 0 : -car.pitch, car.yaw, 0, "YXZ"),
    );
    const idealOffset = this.style === "swarm" ? this.swarmOffset
      : this.style === "cockpit" ? this.cockpitOffset : this.chaseOffset;
    const idealLook = this.style === "swarm" ? this.swarmLook
      : this.style === "cockpit" ? this.cockpitLook : this.chaseLook;
    const offset = idealOffset.clone().applyQuaternion(quat).add(car.position);
    const look = idealLook.clone().applyQuaternion(quat).add(car.position);

    if (this.style === "chase") {
      const speedPull = Math.min(Math.abs(car.speed) * 0.1, 3.5);
      offset.add(new THREE.Vector3(0, 0, -1).applyQuaternion(quat).multiplyScalar(speedPull));
    } else if (this.style === "cockpit") {
      // Slight speed FOV feel via height bob
      offset.y += Math.min(Math.abs(car.speed) * 0.004, 0.25);
    }

    if (!this.initialized) {
      this.currentPos.copy(offset);
      this.currentLook.copy(look);
      this.initialized = true;
    } else {
      const rate = this.style === "cockpit" ? 14 : this.style === "swarm" ? 5 : 9;
      const follow = 1 - Math.exp(-rate * dt);
      this.currentPos.lerp(offset, follow);
      this.currentLook.lerp(look, follow);
    }

    if (this.shake > 0) {
      const s = this.shake * (this.style === "cockpit" ? 0.7 : 1);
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
