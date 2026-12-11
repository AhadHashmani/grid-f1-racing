import * as THREE from "three";
import { DRIVE, steerAuthority } from "../sim/driveParams";
import type { Track } from "../track/Track";
import { createF1CarMesh } from "./CarMesh";

export type CarControls = {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
};

type OpacityMaterial = THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;

export class Car {
  mesh: THREE.Group;
  position = new THREE.Vector3();
  yaw = 0;
  speed = 0;
  alive = true;
  lapCount = 0;
  checkpointIndex = 0;
  score = 0;
  frameOfLastCp = 0;
  lastProgress = 0;
  bestProgress = 0;
  maxSpeed: number;
  rotSpeed: number;
  acceleration: number;
  /** Extra brake bite for race cars (multiply on pedal brake). */
  brakeMult: number;
  color: number;
  translucent = false;
  /** Remaining crash shake time (seconds). */
  crashTimer = 0;
  crashIntensity = 0;
  /** Visual pitch from track grade (radians). */
  pitch = 0;
  /** Surface height under the car. */
  groundY = 0;
  private baseOpacityMaterials: OpacityMaterial[] = [];
  private scrapeCooldown = 0;
  private wheelSpin = 0;
  private readonly wheelMeshes: (THREE.Object3D | undefined)[];
  private readonly frontKnuckles: (THREE.Object3D | undefined)[];

  constructor(
    color = 0xe10600,
    maxSpeed: number = DRIVE.maxSpeed,
    rotSpeed: number = DRIVE.rotSpeed,
    acceleration: number = DRIVE.accel,
    detailed = true,
    brakeMult: number = DRIVE.brakeMult,
  ) {
    this.color = color;
    this.maxSpeed = maxSpeed;
    this.rotSpeed = rotSpeed;
    this.acceleration = acceleration;
    this.brakeMult = brakeMult;
    this.mesh = createF1CarMesh(color, detailed);
    this.wheelMeshes = detailed ? [0, 1, 2, 3].map((index) => this.mesh.getObjectByName(`wheel-spin-${index}`)) : [];
    this.frontKnuckles = detailed ? [0, 1].map((index) => this.mesh.getObjectByName(`steering-knuckle-${index}`)) : [];
    this.cacheMaterials();
  }

  private cacheMaterials() {
    this.mesh.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.material) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          const m = mat as OpacityMaterial;
          if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial || (m as THREE.MeshLambertMaterial).isMeshLambertMaterial) {
            this.baseOpacityMaterials.push(m);
          }
        }
      }
    });
  }

  reset(track: Track, lane = 0) {
    const pose = track.getSpawnPose(lane);
    this.position.copy(pose.position);
    this.yaw = pose.yaw;
    this.speed = 0;
    this.alive = true;
    this.lapCount = 0;
    this.checkpointIndex = 0;
    this.score = 0;
    this.frameOfLastCp = 0;
    this.lastProgress = 0;
    this.bestProgress = 0;
    const ride = track.rideAtProgress(0);
    this.groundY = ride.y;
    this.pitch = ride.pitch;
    this.position.y = ride.y;
    this.crashTimer = 0;
    this.setGhost(false);
    this.syncMesh();
  }

  updateWheels(dt: number, steering: number) {
    this.wheelSpin = (this.wheelSpin + this.speed * dt / 0.373) % (Math.PI * 2);
    this.wheelMeshes.forEach((wheel) => { if (wheel) wheel.rotation.x = this.wheelSpin; });
    this.frontKnuckles.forEach((knuckle) => { if (knuckle) knuckle.rotation.y = steering * 0.23; });
  }

  setGhost(ghost: boolean) {
    if (this.translucent === ghost) return; // skip redundant material uploads (perf)
    this.translucent = ghost;
    for (const mat of this.baseOpacityMaterials) {
      mat.transparent = ghost;
      mat.opacity = ghost ? 0.35 : 1;
      mat.needsUpdate = true;
    }
  }

  /**
   * Tire bottoms sit at local y=0 — place the mesh origin on the asphalt
   * and pitch to the road so all four wheels stay planted on ramps.
   */
  syncMeshFast() {
    this.mesh.position.set(this.position.x, this.groundY, this.position.z);
    this.mesh.rotation.set(-this.pitch, this.yaw, 0, "YXZ");
  }

  syncMesh() {
    const t = performance.now() * 0.001;
    let shakeX = 0;
    let shakeY = 0;
    let shakeRoll = 0;
    let shakePitch = 0;
    if (this.crashTimer > 0) {
      const k = this.crashIntensity * Math.min(1, this.crashTimer * 2.5);
      shakeX = Math.sin(t * 55) * 0.1 * k;
      shakeY = Math.abs(Math.sin(t * 70)) * 0.12 * k;
      shakeRoll = Math.sin(t * 40) * 0.28 * k;
      shakePitch = Math.cos(t * 32) * 0.15 * k;
    }
    // Origin on asphalt; tire radius already lifts the body
    this.mesh.position.set(
      this.position.x + shakeX,
      this.groundY + shakeY,
      this.position.z,
    );
    const lean = THREE.MathUtils.clamp(this.speed * 0.002, 0, 0.1);
    this.mesh.rotation.set(
      -this.pitch + shakePitch,
      this.yaw,
      this.steerInput * -0.035 * lean + shakeRoll,
      "YXZ",
    );
  }

  /** Trigger a bounce / scrape animation — never resets pose to spawn. */
  triggerCrash(intensity = 1) {
    this.crashIntensity = Math.max(this.crashIntensity, Math.min(1.4, intensity));
    this.crashTimer = Math.max(this.crashTimer, 0.45 + intensity * 0.35);
  }

  tickCrash(dt: number) {
    if (this.crashTimer > 0) this.crashTimer = Math.max(0, this.crashTimer - dt);
    if (this.scrapeCooldown > 0) this.scrapeCooldown = Math.max(0, this.scrapeCooldown - dt);
  }

  /** Apply soft wall contact: scrub + yaw kick, rate-limited. Returns true if new impact. */
  applyWallContact(wallNx: number, wallNz: number, hard: boolean): boolean {
    const fresh = this.scrapeCooldown <= 0;
    if (fresh) {
      this.scrapeCooldown = hard ? 0.28 : 0.12;
      this.triggerCrash(hard ? 1.15 : 0.55);
      // Kick nose away from the barrier
      const away = Math.atan2(wallNx, wallNz);
      let dyaw = away - this.yaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      this.yaw += THREE.MathUtils.clamp(dyaw, -0.55, 0.55) * (hard ? 0.55 : 0.28);
      this.speed *= hard ? 0.28 : 0.55;
    } else if (this.speed > 3) {
      this.speed *= 0.92;
    }
    return fresh;
  }

  /** Last frame steer input −1..1 (for cockpit + traction). */
  steerInput = 0;
  throttleInput = 0;
  brakeInput = 0;

  applyControls(controls: CarControls, dt: number) {
    if (!this.alive) return;

    this.throttleInput = controls.forward ? 1 : 0;
    this.brakeInput = controls.backward ? 1 : 0;
    this.steerInput = controls.left && !controls.right ? 1 : controls.right && !controls.left ? -1 : 0;

    const speedNorm = Math.min(1, Math.abs(this.speed) / this.maxSpeed);
    // Traction control: cut drive when steering hard at speed
    const tcCut = Math.min(0.72, Math.abs(this.steerInput) * speedNorm * 0.85);
    // Power curve — strong low-end, fades toward Vmax (real car pull)
    const powerCurve = 1.15 - speedNorm * 0.85;
    const driveScale = (1 - tcCut) * powerCurve;
    // Hill load — uphill eats drive, downhill adds a little
    const gradeLoad = THREE.MathUtils.clamp(1 - this.pitch * 1.8, 0.55, 1.25);

    if (controls.forward && !controls.backward) {
      this.speed = Math.min(
        this.maxSpeed,
        this.speed + this.acceleration * driveScale * gradeLoad * dt,
      );
    }

    if (controls.backward) {
      // Race brakes: bite scales with speed, soft ABS taper near lock
      const brakeBite = this.brakeMult * (0.7 + speedNorm * 0.9);
      const absTaper = speedNorm > 0.92 ? 0.72 : speedNorm > 0.75 ? 0.88 : 1;
      // Trail-brake: allow steer while braking (grip shared)
      const trailCut = 1 - Math.abs(this.steerInput) * 0.22;
      this.speed = Math.max(
        0,
        this.speed - this.acceleration * brakeBite * absTaper * trailCut * dt,
      );
    } else if (!controls.forward) {
      // Engine braking / aero drag when off throttle
      const engineBrake = this.acceleration * (0.18 + speedNorm * 0.22) * dt;
      if (this.speed > 0) this.speed = Math.max(0, this.speed - engineBrake);
      else if (this.speed < 0) this.speed = Math.min(0, this.speed + engineBrake);
    }

    // High-speed cornering scrub — soft TC feel without killing the car
    if (Math.abs(this.steerInput) > 0.2 && speedNorm > 0.45) {
      this.speed *= 1 - (0.35 + speedNorm * 0.45) * Math.abs(this.steerInput) * dt;
    }

    const steerFactor = THREE.MathUtils.clamp(speedNorm, 0.22, 1);
    // Progressive understeer; trail-braking keeps more front bite
    const brakeGrip = this.brakeInput > 0 ? 0.12 : 0;
    const grip = 1 - speedNorm * 0.38 + brakeGrip;
    if (controls.left && !controls.right) this.yaw += this.rotSpeed * steerFactor * grip * dt;
    if (controls.right && !controls.left) this.yaw -= this.rotSpeed * steerFactor * grip * dt;

    this.position.x += Math.sin(this.yaw) * this.speed * dt;
    this.position.z += Math.cos(this.yaw) * this.speed * dt;
    this.syncMesh();
  }

  /** Continuous controls — same formulas as FastTrainer.stepAgent. */
  applyAnalog(throttle: number, steer: number, brake: number, dt: number) {
    if (!this.alive) return;
    if (brake > DRIVE.brakeThresh && throttle < DRIVE.throttleThresh) {
      this.speed = Math.max(0, this.speed - this.acceleration * this.brakeMult * dt);
    } else {
      this.speed = Math.min(
        this.maxSpeed,
        this.speed + this.acceleration * Math.max(DRIVE.minThrottle, throttle) * dt,
      );
      this.speed = Math.max(0, this.speed - this.acceleration * DRIVE.drag * dt);
    }
    const auth = steerAuthority(this.speed);
    const steerFactor =
      DRIVE.steerBase + DRIVE.steerSpeed * Math.min(1, Math.abs(this.speed) / this.maxSpeed);
    this.yaw += steer * auth * this.rotSpeed * steerFactor * dt;
    this.position.x += Math.sin(this.yaw) * this.speed * dt;
    this.position.z += Math.cos(this.yaw) * this.speed * dt;
    this.syncMesh();
  }

  updateRaceProgress(
    track: Track,
    checkpoints: number[],
    frame: number,
    training = false,
    /** Race mode: bounce off walls and keep driving instead of DNF. */
    keepGoing = false,
  ) {
    // Walls are rigid — clamp first so the mesh never sits past the barrier
    if (track.resolveWall(this.position, this.lastProgress)) {
      this.syncMesh();
      if (keepGoing) {
        // Gentle scrape only — never ghost / respawn
        if (this.speed > 2) this.speed *= 0.9;
        this.alive = true;
        this.setGhost(false);
      } else {
        this.alive = false;
        this.setGhost(true);
        const { progress } = track.project(this.position, this.lastProgress);
        this.updateScore(checkpoints.length, progress);
        return;
      }
    }

    const guided = track.project(this.position, this.lastProgress);
    const wrappedForward = track.crossedFinish(this.lastProgress, guided.progress);
    const progress = guided.progress;
    const lateral = guided.lateral;
    if (training && Math.abs(lateral) > track.width * 0.28) {
      this.speed *= 0.985;
    }

    const forward = progress >= this.lastProgress - 0.004 || wrappedForward;

    if (forward && this.checkpointIndex < checkpoints.length) {
      const next = checkpoints[this.checkpointIndex];
      const crossed =
        (this.lastProgress < next && progress >= next) ||
        (wrappedForward && next > 0.85);
      if (crossed) {
        this.checkpointIndex += 1;
        this.frameOfLastCp = frame;
      }
    }

    // Continuous progress reward (handles long gaps between checkpoints)
    if (forward) {
      if (progress >= this.bestProgress || wrappedForward) {
        if (wrappedForward) this.bestProgress = Math.max(this.bestProgress, progress + 1);
        else this.bestProgress = Math.max(this.bestProgress, progress);
      }
    }

    const cleared = this.checkpointIndex >= Math.floor(checkpoints.length * 0.85);
    if (wrappedForward && (cleared || this.checkpointIndex >= checkpoints.length || this.lastProgress > 0.9)) {
      this.lapCount += 1;
      this.checkpointIndex = 0;
      this.frameOfLastCp = frame;
      this.bestProgress = Math.max(this.bestProgress, 1);
    }

    this.lastProgress = progress;
    this.updateScore(checkpoints.length, progress);
  }

  private updateScore(checkpointCount: number, progress: number) {
    // Discrete CPs + continuous progress so partial corner clears still rank higher
    const continuous = Math.min(0.99, Math.max(progress, this.bestProgress % 1));
    this.score =
      this.lapCount * (checkpointCount + 2) +
      this.checkpointIndex +
      continuous;
  }

}
