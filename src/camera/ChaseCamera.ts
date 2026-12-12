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
  private chaseHeight = 4.25;
  private floorHeight = 0;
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
    this.floorHeight = 0;
    this.chaseAim = 1;
    this.chaseDistance = 8.5;
    this.chaseHeight = 4.25;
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

  update(car: Car, dt: number, floorAt?: (x: number, z: number) => number) {
    if (this.style === "chase") {
      this.updateChase(car, dt, floorAt);
      return;
    }

    const pitchAngle = this.style === "cockpit" ? -car.pitch * 0.96 : 0;
    const quat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(pitchAngle, car.yaw, 0, "YXZ"),
    );
    const idealOffset = this.style === "swarm" ? this.swarmOffset : this.cockpitOffset;
    const idealLook = this.style === "swarm" ? this.swarmLook : this.cockpitLook;
    const offset = idealOffset.clone().applyQuaternion(quat).add(car.position);
    const look = idealLook.clone().applyQuaternion(quat).add(car.position);

    if (this.style === "cockpit") {
      if (!this.reducedMotion) {
        offset.y += Math.min(Math.abs(car.speed) * 0.004, 0.25);
      }
      if (floorAt) {
        offset.y = Math.max(offset.y, floorAt(offset.x, offset.z) + 1.15);
        look.y = Math.max(look.y, floorAt(look.x, look.z) + 0.65);
      }
    }

    if (!this.initialized || this.style === "cockpit" || offset.distanceToSquared(this.currentPos) > 625) {
      this.currentPos.copy(offset);
      this.currentLook.copy(look);
      this.initialized = true;
    } else {
      const follow = 1 - Math.exp(-3 * dt);
      this.currentPos.addScaledVector(offset.sub(this.currentPos).clampLength(0, 30), follow);
      this.currentLook.addScaledVector(look.sub(this.currentLook).clampLength(0, 30), follow);
    }

    if (this.shake > 0) {
      const s = this.shake * (this.style === "cockpit" ? 0.7 : 1);
      this.currentPos.x += (Math.random() - 0.5) * 0.45 * s;
      this.currentPos.y += (Math.random() - 0.5) * 0.28 * s;
      this.currentPos.z += (Math.random() - 0.5) * 0.45 * s;
      this.shake = Math.max(0, this.shake - dt * 2.8);
    }

    this.camera.position.copy(this.currentPos);
    if (floorAt && this.style === "swarm") {
      this.camera.position.y = Math.max(this.camera.position.y, floorAt(this.currentPos.x, this.currentPos.z) + 3);
    }
    this.camera.lookAt(this.currentLook);
  }

  private updateChase(car: Car, dt: number, floorAt?: (x: number, z: number) => number) {
    const portrait = this.camera.aspect < 0.9;
    const distance = (portrait ? 10 : 8.5) + (this.reducedMotion ? 0 : Math.min(car.speed * 0.055, 1.6));
    const descentLift = this.reducedMotion ? 0 : Math.max(0, -car.pitch) * 1.4;
    const height = (portrait ? 5.2 : 4.25) + descentLift;
    const aim = 1 + (this.reducedMotion ? 0 : THREE.MathUtils.clamp(car.pitch, -0.35, 0.35) * 2.5);
    const follow = this.initialized ? 1 - Math.exp(-10 * dt) : 1;
    this.chaseDistance = THREE.MathUtils.lerp(this.chaseDistance, distance, follow);
    this.chaseHeight = THREE.MathUtils.lerp(this.chaseHeight, height, follow);
    this.chaseAim = THREE.MathUtils.lerp(this.chaseAim, aim, follow);
    this.shake = Math.max(0, this.shake - dt * 2.8);

    const x = Math.sin(car.yaw);
    const z = Math.cos(car.yaw);
    const cameraX = car.position.x - x * this.chaseDistance;
    const cameraZ = car.position.z - z * this.chaseDistance;
    const targetY = car.position.y + 1.1;
    let clearance = car.position.y + this.chaseHeight;
    if (floorAt) {
      clearance = Math.max(clearance, floorAt(cameraX, cameraZ) + 1.7);
      // Raise the camera above the hill along the sight line as well as under the lens.
      for (const fraction of [0.25, 0.5, 0.75]) {
        const floor = floorAt(car.position.x - x * this.chaseDistance * fraction,
          car.position.z - z * this.chaseDistance * fraction);
        clearance = Math.max(clearance, targetY + (floor + 0.15 - targetY) / fraction);
      }
    }
    this.floorHeight = Math.max(clearance, THREE.MathUtils.lerp(this.floorHeight, clearance,
      this.initialized ? 1 - Math.exp(-4.5 * dt) : 1));
    this.initialized = true;
    this.camera.position.set(cameraX, this.floorHeight + Math.sin(this.shake * 28) * this.shake * 0.12, cameraZ);
    this.camera.lookAt(car.position.x + x * 4, car.position.y + this.chaseAim, car.position.z + z * 4);
  }

  setOrbitOverview(center: THREE.Vector3, radius = 95, height = 78) {
    this.camera.position.set(center.x + radius * 0.35, height, center.z + radius * 0.55);
    this.camera.lookAt(center.x, 0, center.z);
    this.initialized = false;
  }
}
