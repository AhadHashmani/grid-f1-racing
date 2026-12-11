import * as THREE from "three";
import type { Car } from "../car/Car";

export type CameraStyle = "chase" | "cockpit" | "swarm";

export class ChaseCamera {
  camera: THREE.PerspectiveCamera;
  style: CameraStyle = "chase";
  private swarmOffset = new THREE.Vector3(0, 16, -19);
  private swarmLook = new THREE.Vector3(0, 0.6, 7);
  /** Low hood / halo cam — first-person-ish over the nose */
  private cockpitOffset = new THREE.Vector3(0, 1.45, 0.9);
  private cockpitLook = new THREE.Vector3(0, 0.9, 16);
  private currentPos = new THREE.Vector3();
  private currentLook = new THREE.Vector3();
  private initialized = false;
  private shake = 0;
  private chaseHeight = 0;
  private chaseAim = 0;
  private chaseDistance = 9;
  private reducedMotion = false;

  constructor(aspect: number, reducedMotion = false) {
    this.reducedMotion = reducedMotion;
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
    if (!this.reducedMotion) this.shake = Math.min(1.4, this.shake + amount);
  }

  update(car: Car, dt: number) {
    if (this.style === "chase") {
      this.updateChase(car, dt);
      return;
    }

    const quat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(this.style === "swarm" || this.reducedMotion ? 0 : -car.pitch * 0.6, car.yaw, 0, "YXZ"),
    );
    const idealOffset = this.style === "swarm" ? this.swarmOffset : this.cockpitOffset;
    const idealLook = this.style === "swarm" ? this.swarmLook : this.cockpitLook;
    const offset = idealOffset.clone().applyQuaternion(quat).add(car.position);
    const look = idealLook.clone().applyQuaternion(quat).add(car.position);

    if (this.style === "cockpit" && !this.reducedMotion) {
      offset.y += Math.min(Math.abs(car.speed) * 0.004, 0.25);
    }

    if (!this.initialized) {
      this.currentPos.copy(offset);
      this.currentLook.copy(look);
      this.initialized = true;
    } else {
      const rate = this.style === "cockpit" ? 14 : 5;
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

  private updateChase(car: Car, dt: number) {
    const portrait = this.camera.aspect < 0.9;
    const distance = (portrait ? 10 : 8.5) + (this.reducedMotion ? 0 : Math.min(car.speed * 0.08, 1.6));
    const height = car.position.y + (portrait ? 5.2 : 4.25);
    const aim = car.position.y + 1 + (this.reducedMotion ? 0 : THREE.MathUtils.clamp(car.pitch, -0.28, 0.28) * 4);
    const follow = this.initialized ? 1 - Math.exp(-10 * dt) : 1;
    this.chaseDistance = THREE.MathUtils.lerp(this.chaseDistance, distance, follow);
    this.chaseHeight = Math.max(car.position.y + 2.9, THREE.MathUtils.lerp(this.chaseHeight, height, follow));
    this.chaseAim = THREE.MathUtils.lerp(this.chaseAim, aim, follow);
    this.initialized = true;
    this.shake = Math.max(0, this.shake - dt * 2.8);

    // Only height and distance lag. A world-space lerp would cut the corner and drift sideways.
    const x = Math.sin(car.yaw);
    const z = Math.cos(car.yaw);
    this.camera.position.set(
      car.position.x - x * this.chaseDistance,
      this.chaseHeight + Math.sin(this.shake * 28) * this.shake * 0.12,
      car.position.z - z * this.chaseDistance,
    );
    this.camera.lookAt(car.position.x + x * 5, this.chaseAim, car.position.z + z * 5);
  }

  setOrbitOverview(center: THREE.Vector3, radius = 95, height = 78) {
    this.camera.position.set(center.x + radius * 0.35, height, center.z + radius * 0.55);
    this.camera.lookAt(center.x, 0, center.z);
    this.initialized = false;
  }
}
