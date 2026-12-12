import { MAX_PRACTICE_LAPS } from "../sim/TrainingSession";
import * as THREE from "three";
import { SensorRays } from "../ai/SensorRays";
import { Trainer } from "../ai/Trainer";
import { ChaseCamera } from "../camera/ChaseCamera";
import { Car } from "../car/Car";
import { roadPose, settleRoadPose } from "../car/RoadPose";
import { CrashSparks } from "../fx/CrashSparks";
import type { EffekseerImpact } from "../fx/EffekseerImpact";
import type { JoltDebris } from "../fx/JoltDebris";
import { TrainAura } from "../fx/TrainAura";
import { Input } from "../input/Input";
import { FastTrack } from "../sim/FastTrack";
import { FastTrainer, POLICY_STEP_SECONDS, type TimedLap, type PolicyLap, type LapState } from "../sim/FastTrainer";
import { DRIVE } from "../sim/driveParams";
import { Race } from "../sim/Race";
import { Track } from "../track/Track";
import { buildCircuitScenery, clearOfCircuit } from "../track/CircuitScenery";
import { TrackEditor } from "../track/TrackEditor";
import { CURATED_CIRCUITS } from "../track/curatedTracks";
import { DEFAULT_CONTROL_POINTS } from "../track/defaultTrack";
import { elevationForCircuit, proceduralElevation } from "../track/elevation";
import { DEFAULT_THEME, themeForCircuit, type TrackTheme } from "../track/trackThemes";
import { Hud, type GameMode } from "../ui/Hud";

type LapPose = Pick<LapState, "x" | "z" | "yaw" | "speed" | "progress">;

export class Game {
  readonly ready: Promise<void>;
  private renderer: THREE.WebGLRenderer;
  private introCar: Car | null = null;
  private introMotion = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  private scene = new THREE.Scene();
  private readonly sky = new THREE.Mesh(new THREE.SphereGeometry(445, 28, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      horizon: { value: new THREE.Color(0xb8d4ea) },
      zenith: { value: new THREE.Color(0x698db4) },
      sunlight: { value: new THREE.Color(0xfff4e0) },
    },
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 horizon;
      uniform vec3 zenith;
      uniform vec3 sunlight;
      varying vec3 direction;
      void main() {
        vec3 ray = normalize(direction);
        vec3 color = mix(horizon, zenith, smoothstep(0.0, 0.67, max(ray.y, 0.0)));
        float glare = pow(max(dot(ray, normalize(vec3(0.7, 0.46, -0.45))), 0.0), 26.0);
        gl_FragColor = vec4(color + sunlight * glare * 0.13, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }));
  private chase: ChaseCamera;
  private lastFrameMs = performance.now();
  private animationFrame = 0;
  private track: Track;
  private editor: TrackEditor;
  private trainer = new Trainer();
  private input = new Input();
  private hud: Hud;
  private mode: GameMode = "menu";
  private carGroup = new THREE.Group();
  private sensorGroup = new THREE.Group();
  private visualCars: Car[] = [];
  private player: Car | null = null;
  private rival: Car | null = null;
  private race: Race | null = null;
  private raceAccumulator = 0;
  private readonly previousLapPose = new WeakMap<TimedLap, LapPose>();
  private impactCooldown = 0;
  private raceImpacts = 0;
  private lastContactTime = -Infinity;
  private raceCamera: "chase" | "cockpit" = "chase";
  private steering = 0;
  private watchCar: Car | null = null;
  private watchLap: PolicyLap | null = null;
  private watchAccumulator = 0;
  private autoRace = true;
  private autoRaceAt: number | null = null;
  private trainingAccumulator = 0;
  private shownTrainingCrashes = 0;
  private trainingBursts = 0;
  private sessionTime = 0;
  private finished = false;
  /** Race start lights: red → yellow → green → go. Null when racing. */
  private lightsPhase: "red" | "yellow" | "green" | null = null;
  private lightsTimer = 0;
  private overviewCenter = new THREE.Vector3(0, 0, 0);
  private anim = 0;
  private frameCount = 0;
  private container: HTMLElement;
  private circuitIndex = 0;
  private sensorRays = new SensorRays(DRIVE.rayCount);
  private watchCoach = false;
  private learningFocus = -1;
  /** Same geometry the brains trained on — used for race/watch sensing. */
  private driveTrack: FastTrack | null = null;
  private colors = [0xe10600, 0x00d2be, 0xff8700, 0x3b82f6, 0xa855f7, 0xf43f5e, 0x22c55e, 0xeab308];
  private worldRoot = new THREE.Group();
  private groundMesh: THREE.Mesh | null = null;
  private hemiLight: THREE.HemisphereLight | null = null;
  private sunLight: THREE.DirectionalLight | null = null;
  private arenaProps = new THREE.Group();
  private sparks = new CrashSparks();
  private debris: JoltDebris | null = null;
  private impactEffect: EffekseerImpact | null = null;
  private requestedDebris = false;
  private trainAura = new TrainAura(80);
  private fillLight: THREE.DirectionalLight | null = null;

  constructor(container: HTMLElement) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: "high-performance",
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.domElement.style.zIndex = "0";
    this.renderer.domElement.style.position = "absolute";
    this.renderer.domElement.style.pointerEvents = "none";
    container.appendChild(this.renderer.domElement);

    this.chase = new ChaseCamera(container.clientWidth / container.clientHeight, !this.introMotion);
    this.track = new Track(DEFAULT_CONTROL_POINTS);
    this.sky.renderOrder = -10;
    this.scene.add(this.sky, this.track.meshGroup);
    this.scene.add(this.carGroup);
    this.scene.add(this.sensorGroup);
    this.scene.add(this.sparks.group);
    this.scene.add(this.trainAura.group);
    this.sensorGroup.add(this.sensorRays.group);
    // Default Monza elevation
    this.track.setElevation(elevationForCircuit("monza"));

    this.buildWorld();
    this.editor = new TrackEditor(this.scene, this.track, this.renderer.domElement);
    this.editor.setOnChange(() => {
      this.trainer.setTrackHash(this.track.hashLayout());
      this.refreshReadyState();
      if (this.mode === "edit") this.setEditCamera();
      this.rebuildArenaProps(this.track.theme);
    });
    this.editor.setOnSnap(() => {
      this.hud.showBanner("WALLS SNAPPED · CLEAR LAP");
    });
    this.trainer.setTrackHash(this.track.hashLayout());

    this.hud = new Hud(container);
    this.hud.setHandlers(
      (mode) => this.setMode(mode),
      (action) => this.handleAction(action),
      (control, down) => this.input.setTouch(control, down),
    );
    this.refreshReadyState();

    window.addEventListener("resize", () => this.onResize());
    window.addEventListener("keydown", (e) => {
      if (e.code === "KeyC" && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && this.mode === "race") {
        this.switchRaceCamera();
        return;
      }
      if (e.target instanceof HTMLElement && e.target.closest("button, input, select, textarea")) return;
      if (e.code === "Space" && this.mode === "train" && this.trainer.fast?.observationDone) {
        e.preventDefault();
        this.setMode("watch");
      }
      // Edit shortcuts — reliable for automation when pointer hit-tests miss
      if (this.mode === "edit" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.code === "KeyR") {
          e.preventDefault();
          this.handleAction("random-track");
        } else if (e.code === "KeyT") {
          e.preventDefault();
          this.handleAction("start-train");
        }
      }
    });

    this.fitOverview();
    this.editor.setEnabled(false);
    this.setCanvasInteractive(false);
    this.hud.setMode("menu");
    this.exposeDebugApi();
    this.ready = this.openingShot();
  }

  private async openingShot() {
    const car = new Car(0xe10600);
    car.reset(this.track);
    this.introCar = car;
    this.carGroup.add(car.mesh);
    this.container.classList.add("opening-shot");
    try {
      this.frameIntro();
      const camera = this.chase.camera;
      const compiled = this.renderer.compileAsync(this.scene, camera);
      this.tick();
      await compiled;
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    } catch (error) {
      cancelAnimationFrame(this.animationFrame);
      this.renderer.dispose();
      throw error;
    } finally {
      this.introCar = null;
      this.clearCars();
      this.container.classList.remove("opening-shot");
    }
  }

  private frameIntro() {
    const car = this.introCar;
    if (!car) return;
    const angle = this.introMotion ? Math.min(this.anim * 0.18, 0.5) : 0;
    const yaw = car.yaw + angle;
    const portrait = this.chase.camera.aspect < 0.8;
    const side = portrait ? 5.1 : 3.8;
    const front = portrait ? 7.0 : 5.3;
    this.chase.camera.position.set(
      car.position.x + Math.cos(yaw) * side + Math.sin(yaw) * front,
      car.position.y + 1.65,
      car.position.z - Math.sin(yaw) * side + Math.cos(yaw) * front,
    );
    this.chase.camera.lookAt(car.position.x, car.position.y + 0.65, car.position.z);
  }

  /** Playwright / probe harness — read swarm wall clearance without UI clicks. */
  private exposeDebugApi() {
    const self = this;
    (window as unknown as { __grid?: object }).__grid = {
      getMode: () => self.mode,
      impactEffectsReady: () => self.debris !== null && self.impactEffect !== null,
      sceneryClearance: () => {
        const layout = new FastTrack(self.track.controlPoints, self.track.width);
        let total = 0;
        let blocked = 0;
        self.arenaProps.traverse((object) => {
          const { placements, footprint } = object.userData;
          if (!Array.isArray(placements)) return;
          for (const { x, z, scale } of placements) {
            total += 1;
            if (!clearOfCircuit(layout, x, z, footprint * scale)) blocked += 1;
          }
        });
        return { total, blocked };
      },
      cameraSnapshot: () => {
        const car = self.player ?? self.watchCar ?? self.visualCars[self.learningFocus];
        const camera = self.chase.camera.position;
        return {
          style: self.chase.style,
          position: camera.toArray(),
          car: car?.position.toArray(),
          yaw: car?.yaw,
          pitch: car?.pitch,
          floor: car ? self.driveTrack?.cameraFloor(camera.x, camera.z, car.lastProgress) : undefined,
        };
      },
      raceSnapshot: () => self.race ? {
        sessionTime: self.sessionTime,
        position: [self.race.player.state.x, self.race.player.state.z],
        speed: self.race.player.state.speed,
        contacts: self.race.player.state.wallContacts,
        strongest: self.race.player.state.lastContact?.strength ?? 0,
        effekseerBursts: self.impactEffect?.bursts ?? 0,
      } : null,
      randomTrack: () => self.handleAction("random-track"),
      startEdit: () => self.handleAction("start-edit"),
      startTrain: () => self.handleAction("start-train"),
      fastLearn: () => self.handleAction("fast-learn"),
      isRaceReady: () => self.hasTrainedChampion(),
      trainingProgress: () => self.trainer.trainingProgress(),
      trainingSnapshot: () => {
        const session = self.trainer.fast?.observation;
        return session ? {
          elapsed: session.elapsed, lapWindow: session.lapWindow, timeLimit: session.timeLimit, cleanLaps: session.cleanLaps,
          crashes: session.crashCount, renderedCrashes: self.trainingBursts,
          paceTrials: self.trainer.fast!.paceTrials, paceCleanTrials: self.trainer.fast!.paceCleanTrials,
          drivers: session.drivers.map(({ attempts, crashes, updates, lessons }) => ({ attempts, crashes, updates, lessons })),
        } : null;
      },
      getTrainer: () => self.trainer,
      getDriveTrack: () => self.driveTrack,
      getTrackWidth: () => self.track.width,
      editorHandles: () => {
        const rect = self.renderer.domElement.getBoundingClientRect();
        return self.editor.handles.map((handle) => {
          const projected = handle.position.clone().project(self.editor.camera);
          return {
            x: rect.left + ((projected.x + 1) * rect.width) / 2,
            y: rect.top + ((1 - projected.y) * rect.height) / 2,
            trackX: handle.position.x,
            trackZ: handle.position.z,
          };
        });
      },
      /** Worst lateral past driveHalf among alive agents (≤0 means inside bounds). */
      maxWallOvershoot() {
        const ft = self.trainer.fast?.track ?? self.driveTrack;
        const agents = self.trainer.fast?.agents;
        if (!ft || !agents) return 0;
        const limit = self.track.width * 0.5 - DRIVE.carHalf;
        let worst = 0;
        for (const a of agents) {
          if (!a.alive) continue;
          const p = ft.project(a.x, a.z, a.progress);
          worst = Math.max(worst, Math.abs(p.lateral) - limit);
        }
        return worst;
      },
      snap() {
        return {
          mode: self.mode,
          generation: self.trainer.generation,
          alive: self.trainer.getAliveCount(),
          best: self.trainer.bestScore,
          overshoot: (window as unknown as { __grid: { maxWallOvershoot: () => number } }).__grid.maxWallOvershoot(),
          fpsHint: self.frameCount > 0 ? self.anim / self.frameCount : 0,
        };
      },
    };
  }

  /** Canvas only receives pointers in edit/race — never under menu/train overlays. */
  private setCanvasInteractive(on: boolean) {
    this.renderer.domElement.style.pointerEvents = on ? "auto" : "none";
    this.container.classList.toggle("canvas-interactive", on);
  }

  private buildWorld() {
    this.scene.add(this.worldRoot);
    this.hemiLight = new THREE.HemisphereLight(0xd8e8ff, 0x3a4a28, 0.95);
    this.worldRoot.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff4e0, 1.65);
    this.sunLight.position.set(60, 110, 40);
    this.worldRoot.add(this.sunLight);

    this.fillLight = new THREE.DirectionalLight(0xb8d4ff, 0.45);
    this.fillLight.position.set(-40, 40, -50);
    this.worldRoot.add(this.fillLight);

    const amb = new THREE.AmbientLight(0xffffff, 0.22);
    this.worldRoot.add(amb);

    this.groundMesh = new THREE.Mesh(
      new THREE.CircleGeometry(280, 96),
      new THREE.MeshStandardMaterial({
        map: this.makeMowedGrassTexture(0x3a6b2e),
        roughness: 0.9,
        metalness: 0.02,
      }),
    );
    this.groundMesh.rotation.x = -Math.PI / 2;
    this.groundMesh.position.y = -0.06;
    this.worldRoot.add(this.groundMesh);
    this.worldRoot.add(this.arenaProps);

    this.renderer.toneMappingExposure = 1.12;
    this.applyTheme(DEFAULT_THEME);
  }

  /** Daylight GP lighting + grass for the active circuit theme. */
  private applyTheme(theme: TrackTheme) {
    this.scene.background = new THREE.Color(theme.fog);
    this.sky.material.uniforms.horizon.value.setHex(theme.fog);
    this.sky.material.uniforms.zenith.value.setHex(theme.sky).multiplyScalar(0.72);
    this.sky.material.uniforms.sunlight.value.setHex(theme.sun);
    this.scene.fog = new THREE.Fog(theme.fog, theme.fogNear * 1.15, theme.fogFar * 1.35);
    if (this.hemiLight) {
      this.hemiLight.color.setHex(theme.hemiSky);
      this.hemiLight.groundColor.setHex(theme.hemiGround);
      this.hemiLight.intensity = 0.95;
    }
    if (this.sunLight) {
      this.sunLight.color.setHex(theme.sun);
      this.sunLight.intensity = 1.65;
    }
    if (this.fillLight) this.fillLight.intensity = 0.4;
    if (this.groundMesh) {
      const mat = this.groundMesh.material as THREE.MeshStandardMaterial;
      if (mat.map) mat.map.dispose();
      mat.map = this.makeMowedGrassTexture(theme.ground);
      mat.color.setHex(0xffffff);
      mat.emissive = new THREE.Color(0x000000);
      mat.emissiveIntensity = 0;
      mat.needsUpdate = true;
    }
    this.track.setTheme(theme);
    this.rebuildArenaProps(theme);
  }

  /** Striped paddock grass — lighter/darker bands like a real infield. */
  private makeMowedGrassTexture(base: number): THREE.CanvasTexture {
    const size = 512;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    const r = (base >> 16) & 255;
    const g = (base >> 8) & 255;
    const b = base & 255;
    const stripe = 64;
    for (let y = 0; y < size; y += stripe) {
      const lit = (Math.floor(y / stripe) % 2) === 0;
      const dr = lit ? 6 : -4;
      const dg = lit ? 9 : -5;
      const db = lit ? 3 : -3;
      ctx.fillStyle = `rgb(${Math.max(0, Math.min(255, r + dr))},${Math.max(0, Math.min(255, g + dg))},${Math.max(0, Math.min(255, b + db))})`;
      ctx.fillRect(0, y, size, stripe);
    }
    for (let i = 0; i < 900; i++) {
      const n = (Math.random() * 20 - 10) | 0;
      ctx.fillStyle = `rgba(${Math.max(0, r + n)},${Math.max(0, g + n)},${Math.max(0, b + n)},0.35)`;
      ctx.fillRect((Math.random() * size) | 0, (Math.random() * size) | 0, 2, 2);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(10, 10);
    tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private rebuildArenaProps(theme: TrackTheme) {
    this.arenaProps.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      (object.material as THREE.Material).dispose();
      if (object instanceof THREE.InstancedMesh) object.dispose();
    });
    this.arenaProps.clear();
    this.arenaProps.add(buildCircuitScenery(this.track, theme));
  }

  private fitOverview() {
    let cx = 0;
    let cz = 0;
    for (const p of this.track.controlPoints) {
      cx += p.x;
      cz += p.z;
    }
    cx /= this.track.controlPoints.length;
    cz /= this.track.controlPoints.length;
    this.overviewCenter.set(cx, 0, cz);
    // Lower / closer so solid barrier decks read in 3D (not a flat top-down sketch)
    this.chase.setOrbitOverview(this.overviewCenter, 128, 88);
  }

  private handleAction(action: string) {
    if (action.startsWith("circuit:")) {
      const index = CURATED_CIRCUITS.findIndex((circuit) => circuit.id === action.slice(8));
      if (index >= 0) this.selectCircuit(index);
      return;
    }
    switch (action) {
      case "start-edit":
        this.setMode("edit");
        break;
      case "start-train":
        this.setMode("train");
        break;
      case "start-race":
        if (!this.hasTrainedChampion()) {
          this.showTrainFirst();
          break;
        }
        this.setMode("race");
        break;
      case "retry-race":
        this.setMode("race");
        break;
      case "lab-focus":
        this.watchCoach = !this.watchCoach;
        this.learningFocus = -1;
        break;
      case "auto-race":
        this.autoRace = !this.autoRace;
        this.autoRaceAt = this.autoRace && this.trainer.fast?.observationDone && this.trainer.fast.champion ? performance.now() + 12000 : null;
        this.hud.setAutoRace(this.autoRace, this.autoRaceAt === null ? null : 12);
        break;
      case "hold-report":
        if (this.autoRaceAt !== null) {
          this.autoRaceAt = null;
          this.hud.setAutoRace(this.autoRace, null);
        }
        break;
      case "switch-camera":
        this.switchRaceCamera();
        break;
      case "back-menu":
        this.setMode("menu");
        break;
      case "watch-champ":
        if (!this.hasTrainedChampion()) {
          this.showTrainFirst();
          break;
        }
        this.setMode("watch");
        break;
      case "reset-track":
        this.selectCircuit(0, false);
        this.hud.showBanner("TRACK RESET");
        break;
      case "random-track": {
        const offset = 1 + Math.floor(Math.random() * (CURATED_CIRCUITS.length - 1));
        this.selectCircuit((this.circuitIndex + offset) % CURATED_CIRCUITS.length);
        break;
      }
      case "next-circuit":
        this.selectCircuit((this.circuitIndex + 1) % CURATED_CIRCUITS.length);
        break;
      case "retrain-fresh":
        this.beginTraining(true);

        break;
      case "fast-learn":
        this.trainer.playbackSpeed = this.trainer.playbackSpeed === 4 ? 8 : 4;
        this.hud.setFastLearn(this.trainer.playbackSpeed);

        break;
    }
  }

  private setEditCamera() {
    const canvas = this.renderer.domElement.getBoundingClientRect();
    const topBar = this.container.querySelector(".top-bar")?.getBoundingClientRect();
    const actions = this.container.querySelector("#edit-coach")?.getBoundingClientRect();
    this.editor.fitCamera(
      Math.max(0, (topBar?.bottom ?? canvas.top) - canvas.top),
      Math.max(0, canvas.bottom - (actions?.top ?? canvas.bottom)),
    );
  }

  private refreshDriveTrack() {
    this.driveTrack = new FastTrack(this.track.controlPoints, this.track.width, this.track.elevation);
  }

  private surfacePose(x: number, z: number, yaw: number, progress: number) {
    const track = this.driveTrack;
    if (!track) return this.track.rideAtProgress(progress);
    return roadPose(x, z, yaw, (px, pz) => track.roadHeight(px, pz, progress));
  }

  private syncCarToTrack(car: Car, dt: number) {
    const { x, z } = car.position;
    const target = this.surfacePose(x, z, car.yaw, car.lastProgress);
    // A wheel near the inside of a tight bend can sample a different part of the ribbon.
    // Follow the road's forward grade for chassis attitude, keeping axle samples for ride height.
    if (this.driveTrack) target.pitch = Math.atan(this.driveTrack.roadGradeAt(x, z, car.yaw, car.lastProgress));
    const pose = settleRoadPose(car.groundY, car.pitch, target, dt);
    const surface = this.driveTrack?.roadHeight(x, z, car.lastProgress) ?? target.y;
    // On a climb, the suspension can lag the axle pitch but the hull must stay above the road.
    car.groundY = Math.max(surface - 0.025, Math.min(pose.y, surface + 0.10));
    car.pitch = pose.pitch;
    car.position.y = car.groundY;
    car.syncMesh();
  }

  private selectCircuit(index: number, autoTrain = this.mode !== "edit") {
    this.circuitIndex = index;
    const layout = CURATED_CIRCUITS[index];
    this.hud.setCircuit(layout.name);
    this.track.setElevation(elevationForCircuit(layout.id) ?? proceduralElevation(layout.seed));
    this.editor.resetToDefault(layout.points);
    this.applyTheme(themeForCircuit(layout.id));
    this.refreshDriveTrack();
    if (autoTrain) this.setMode("train");
  }

  private hasTrainedChampion(): boolean {
    this.trainer.setTrackHash(this.track.hashLayout());
    if (this.mode === "train" && this.trainer.fast?.observation) return this.trainer.fast.observationDone && !!this.trainer.fast.champion;
    return !!(this.trainer.champion || this.trainer.hasSavedChampion());
  }

  private refreshReadyState() {
    this.hud.setTrainedReady(this.hasTrainedChampion());
  }

  private showTrainFirst() {
    this.mode = "menu";
    this.clearCars();
    this.editor.setEnabled(false);
    this.setCanvasInteractive(false);
    this.hud.setMode("menu");
    this.hud.showResult(
      "Train first",
      "Watch the swarm learn. Watch and Race unlock when the saved model completes a lap on its own.",
      [
        { label: "Watch the cars learn", action: "start-train", primary: true },
        { label: "Shape the track", action: "start-edit" },
        { label: "Menu", action: "back-menu" },
      ],
    );
  }

  private beginTraining(forceFresh: boolean) {
    const hash = this.track.hashLayout();
    this.trainer.setTrackHash(hash);
    this.trainer.startForCurrentTrack(this.track.controlPoints, this.track.width, hash, forceFresh, this.track.elevation, true);
    this.refreshDriveTrack();
    this.mode = "train";
    this.autoRaceAt = null;
    this.trainingAccumulator = 0;
    this.shownTrainingCrashes = 0;
    this.trainingBursts = 0;
    this.sessionTime = 0;
    this.finished = false;
    this.watchCoach = false;
    this.learningFocus = -1;
    this.hud.hideOverlay();
    this.hud.setMode("train");
    this.editor.setEnabled(false);
    this.setCanvasInteractive(false); // overview only — watch all cars
    this.buildVisualSwarm();
    this.chase.setStyle("swarm");
    this.chase.reset();
    this.hud.setFastLearn(this.trainer.playbackSpeed);
    this.hud.setAutoRace(this.autoRace, null);
    this.refreshReadyState();
  }

  setMode(mode: GameMode) {
    this.finished = false;
    this.sessionTime = 0;
    this.autoRaceAt = null;
    this.hud.hideOverlay();
    this.editor.setEnabled(mode === "edit");
    this.input.clearTouch();
    this.sensorRays.setVisible(false);
    this.chase.reset();
    this.watchCar = null;
    this.watchLap = null;
    this.watchAccumulator = 0;
    this.race = null;
    this.raceAccumulator = 0;
    this.lightsPhase = null;
    this.lightsTimer = 0;
    this.hud.hideStartLights();

    if (mode === "watch" || mode === "race") {
      if (!this.hasTrainedChampion()) {
        this.showTrainFirst();
        return;
      }
    }

    this.mode = mode;
    this.hud.setMode(mode);
    this.setCanvasInteractive(mode === "edit" || mode === "race" || mode === "watch");
    this.clearCars();
    this.chase.setStyle(mode === "race" ? this.raceCamera : mode === "watch" ? "cockpit" : "chase");

    if (mode === "menu" || mode === "edit") {
      this.fitOverview();
      this.refreshReadyState();
      if (mode === "edit") {
        this.setEditCamera();
        this.setCanvasInteractive(true);
      }
      if (mode === "menu") {
        this.hud.setMode("menu");
        this.setCanvasInteractive(false);
      }
      return;
    }

    if (mode === "train") {
      this.beginTraining(false);
      this.sensorRays.setVisible(true);

      return;
    }

    if (mode === "watch") {
      this.refreshDriveTrack();
      const brain = this.trainer.champion ?? this.trainer.loadChampionBrain();
      if (!brain || !this.driveTrack) {
        this.showTrainFirst();
        return;
      }
      this.watchLap = new FastTrainer(this.driveTrack).startPolicyLap(brain);
      this.watchCar = new Car(0xe10600, DRIVE.maxSpeed, DRIVE.rotSpeed, DRIVE.accel);
      this.carGroup.add(this.watchCar.mesh);
      this.syncLapCar(this.watchCar, this.watchLap);
      this.followCar(this.watchCar, 1);
      this.hud.showBanner("LEARNED DRIVER · NO ASSISTS");
      return;
    }

    if (mode === "race") this.startRace();
  }

  private switchRaceCamera() {
    if (this.mode !== "race" || !this.player) return;
    this.raceCamera = this.raceCamera === "chase" ? "cockpit" : "chase";
    this.chase.setStyle(this.raceCamera);
    this.followCar(this.player, 1);
    this.hud.setRaceCamera(this.raceCamera === "chase" ? "Chase" : "Hood");
  }

  private startRace() {
    this.refreshDriveTrack();
    const brain = this.trainer.champion ?? this.trainer.loadChampionBrain();
    if (!brain || !this.driveTrack) {
      this.showTrainFirst();
      return;
    }

    this.prepareDebris();
    this.steering = 0;
    this.impactCooldown = 0;
    this.raceImpacts = 0;
    this.lastContactTime = -Infinity;
    this.race = new Race(this.driveTrack, brain, () => {
      const input = this.input.getRacingControls();
      const steer = Number(input.left) - Number(input.right);
      const rate = steer === 0 ? 9 : 5.5;
      this.steering = THREE.MathUtils.lerp(this.steering, steer, 1 - Math.exp(-rate * POLICY_STEP_SECONDS));
      return {
        throttle: Number(input.forward && !input.backward),
        brake: Number(input.backward),
        steer: this.steering,
      };
    });

    this.player = new Car(0xe10600);
    this.rival = new Car(0x00d2be);
    this.syncLapCar(this.player, this.race.player);
    this.syncLapCar(this.rival, this.race.rival);
    this.carGroup.add(this.player.mesh, this.rival.mesh);
    this.lightsPhase = "red";
    this.lightsTimer = 0;
    this.chase.reset();
    this.followCar(this.player, 1);
    this.hud.setRaceCamera(this.raceCamera === "chase" ? "Chase" : "Hood");
    this.hud.showStartLights("red");
  }

  private prepareDebris() {
    if (this.requestedDebris) return;
    this.requestedDebris = true;
    void import("../fx/EffekseerImpact")
      .then(({ loadEffekseerImpact }) => loadEffekseerImpact(this.renderer))
      .then((effect) => { this.impactEffect = effect; })
      .catch(() => { /* Sparks and smoke still render on the main scene. */ });
    void import("../fx/loadJoltDebris")
      .then(({ loadJoltDebris }) => loadJoltDebris())
      .then((debris) => {
        this.debris = debris;
        this.scene.add(debris.group);
      })
      .catch(() => {
        // The lightweight spark effect still works when WebAssembly is unavailable.
      });
  }

  private clearCars() {
    this.debris?.clear();
    this.impactEffect?.clear();
    this.trainAura.clear();
    this.trainAura.setVisible(false);
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    this.carGroup.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      geometries.add(object.geometry);
      const meshMaterials = Array.isArray(object.material) ? object.material : [object.material];
      meshMaterials.forEach((material) => materials.add(material));
    });
    this.carGroup.clear();
    geometries.forEach((geometry) => geometry.dispose());
    materials.forEach((material) => material.dispose());
    this.visualCars = [];
    this.player = null;
    this.rival = null;
  }

  private buildVisualSwarm() {
    this.clearCars();
    const n = this.trainer.fast?.agents.length ?? 24;
    for (let i = 0; i < n; i++) {
      const car = new Car(this.colors[i % this.colors.length], DRIVE.maxSpeed, DRIVE.rotSpeed, DRIVE.accel, false);
      car.reset(this.track, (i % 5) - 2);
      this.visualCars.push(car);
      this.carGroup.add(car.mesh);
    }
    this.syncVisualFromFast();
  }

  private syncVisualFromFast() {
    const trainer = this.trainer.fast;
    if (!trainer) return;
    const { agents } = trainer;
    let leader = this.learningFocus;
    if (!agents[leader] || agents[leader].coach !== this.watchCoach) {
      let score = -Infinity;
      for (let i = 0; i < agents.length; i++) {
        const agent = agents[i];
        if (!agent.alive || agent.coach !== this.watchCoach || agent.score <= score) continue;
        score = agent.score;
        leader = i;
      }
      if (leader < 0) leader = trainer.leaderIndex;
    }
    this.learningFocus = leader;
    this.trainAura.setVisible(true);

    // Rebuild visuals if population size changed after a generation
    if (this.visualCars.length !== agents.length) {
      this.buildVisualSwarm();
      return;
    }

    let bestScore = 0.001;
    for (const a of agents) if (a) bestScore = Math.max(bestScore, a.score);

    for (let i = 0; i < this.visualCars.length; i++) {
      const a = agents[i];
      const car = this.visualCars[i];
      if (!a) continue;
      const progress = a.progress ?? 0;
      const ride = this.surfacePose(a.x, a.z, a.yaw, progress);
      car.groundY = ride.y;
      car.pitch = ride.pitch;
      car.position.set(a.x, ride.y, a.z);
      car.yaw = a.yaw;
      car.lastProgress = progress;
      car.speed = a.speed;
      car.alive = a.alive;
      car.setGhost(!a.alive);
      car.mesh.visible = true;
      const isLeader = i === leader && a.alive;
      car.syncMeshFast();
      const fitness = Math.min(1, a.score / bestScore);
      this.trainAura.updateCar(i, a.x, ride.y, a.z, a.alive, isLeader, fitness);
    }

    const lead = agents[leader];
    if (lead?.alive && this.frameCount % 2 === 0) {
      const reading = lead.telemetry;
      const y = this.track.heightAtProgress(reading.progress);
      this.sensorRays.update(reading.x, y + 0.35, reading.z, reading.yaw, reading.input, (x, z) => {
        const progress = trainer.track.surfaceProgress(x, z, reading.progress);
        return this.track.heightAtProgress(progress) + 0.35;
      });
      this.sensorRays.setVisible(true);
    } else if (!lead?.alive) {
      this.sensorRays.setVisible(false);
    }
    if (lead && this.frameCount % 6 === 0) this.hud.trainingLab.update(trainer, lead, leader, this.watchCoach);
  }

  private onResize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    this.chase.camera.aspect = w / h;
    this.chase.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.mode === "edit") this.setEditCamera();
  }

  private tick = () => {
    this.animationFrame = requestAnimationFrame(this.tick);
    const now = performance.now();
    const dt = Math.min((now - this.lastFrameMs) / 1000, 0.05);
    this.lastFrameMs = now;
    this.anim += dt;
    this.frameCount += 1;

    this.sparks.update(dt);
    this.debris?.update(dt);

    if (this.introCar) {
      this.frameIntro();
    } else if (this.mode === "edit") {
      this.editor.updateVisuals(this.anim);
    } else if (this.mode === "menu") {
      const r = 100;
      const t = this.anim * 0.12;
      this.chase.camera.position.set(
        this.overviewCenter.x + Math.cos(t) * r * 0.55,
        78,
        this.overviewCenter.z + Math.sin(t) * r * 0.55,
      );
      this.chase.camera.lookAt(this.overviewCenter);
    } else if (this.mode === "train") {
      this.updateTraining(dt);
      const leader = this.visualCars[this.learningFocus];
      if (this.mode === "train" && leader) this.followCar(leader, dt);
    } else if (this.mode === "watch") {
      this.updateWatch(dt);
    } else if (this.mode === "race") {
      this.updateRace(dt);
    }

    if (this.mode !== "train" || this.frameCount % 4 === 0) this.updateHud();
    const activeCamera = this.mode === "edit" ? this.editor.camera : this.chase.camera;
    this.sky.position.copy(activeCamera.position);
    this.renderer.render(this.scene, activeCamera);
    if (this.mode === "race") this.impactEffect?.draw(this.renderer, this.chase.camera, dt);
  };

  private updateTraining(dt: number) {
    if (this.autoRaceAt !== null) {
      const remaining = (this.autoRaceAt - performance.now()) / 1000;
      if (remaining <= 0) this.setMode("race");
      else this.hud.setAutoRace(this.autoRace, remaining);
    }
    if (this.mode !== "train" || this.finished) return;
    const fast = this.trainer.fast;
    const session = fast?.observation;
    if (!fast || !session) return;
    const speed = this.trainer.playbackSpeed;
    this.trainingAccumulator = Math.min(speed * 0.05, this.trainingAccumulator + dt * speed);
    const steps = Math.floor(this.trainingAccumulator / POLICY_STEP_SECONDS);
    if (steps === 0) return;
    // Timed candidate evaluations do extra work alongside every swarm tick.
    const deadline = this.trainer.fast?.chasingBestTime ? performance.now() + 12 : Infinity;
    // Give accelerated playback a minimum share of each frame during model search.
    const minimumSteps = Math.ceil(dt * speed * 0.5 / POLICY_STEP_SECONDS);
    const { stepped } = this.trainer.liveStep(steps, deadline, minimumSteps);
    this.trainingAccumulator -= stepped * POLICY_STEP_SECONDS;
    this.sessionTime = session.elapsed;
    this.syncVisualFromFast();

    const arrivals = session.crashCount - this.shownTrainingCrashes;
    if (arrivals > 0) {
      const focus = this.visualCars[this.learningFocus]?.position;
      const crashes = session.crashes.slice(-Math.min(arrivals, session.crashes.length));
      if (focus) crashes.sort((a, b) =>
        (a.x - focus.x) ** 2 + (a.z - focus.z) ** 2 - (b.x - focus.x) ** 2 - (b.z - focus.z) ** 2);
      for (const hit of crashes.slice(0, 3)) {
        const y = fast.track.surfaceHeight(hit.x, hit.z, hit.progress);
        this.sparks.burst(hit.x, y + 0.18, hit.z, hit.nx, hit.nz, Math.max(0.55, hit.strength));
        this.trainingBursts++;
      }
      this.shownTrainingCrashes = session.crashCount;
    }
    if (fast.observationDone) {
      this.finished = true;
      this.refreshReadyState();
      this.hud.showTrainingReport(fast);
      this.autoRaceAt = this.autoRace && fast.champion ? performance.now() + 12000 : null;
      this.hud.setAutoRace(this.autoRace, this.autoRaceAt === null ? null : 12);
    }
  }

  private followCar(car: Car, dt: number) {
    this.chase.update(car, dt, (x, z) => this.driveTrack?.cameraFloor(x, z, car.lastProgress) ?? 0);
  }

  private saveLapPose(lap: TimedLap) {
    const { x, z, yaw, speed, progress } = lap.state;
    const previous = this.previousLapPose.get(lap);
    if (previous) Object.assign(previous, { x, z, yaw, speed, progress });
    else this.previousLapPose.set(lap, { x, z, yaw, speed, progress });
  }

  private updateWatch(dt: number) {
    const car = this.watchCar;
    const lap = this.watchLap;
    if (!car || !lap || lap.done) return;
    this.watchAccumulator += dt;
    while (this.watchAccumulator >= POLICY_STEP_SECONDS && !lap.done) {
      this.saveLapPose(lap);
      lap.step();
      this.watchAccumulator -= POLICY_STEP_SECONDS;
    }
    this.sessionTime = lap.state.framesAlive * POLICY_STEP_SECONDS;
    this.syncLapCar(car, lap, dt, lap.done ? 1 : this.watchAccumulator / POLICY_STEP_SECONDS);
    this.followCar(car, dt);
    if (lap.done) {
      const time = lap.lapTime;
      this.finished = true;
      this.hud.showResult(
        time === null ? "Lap incomplete" : `${time.toFixed(2)} s`,
        time === null ? "The learned driver didn’t complete this attempt." : "Completed by the saved model using its own controls.",
        [
          { label: "Watch again", action: "watch-champ", primary: true },
          { label: "Race champion", action: "start-race" },
          { label: "Menu", action: "back-menu" },
        ],
      );
    }
  }

  private syncLapCar(car: Car, lap: TimedLap, dt = 0, alpha = 1) {
    const state = lap.state;
    const previous = this.previousLapPose.get(lap) ?? state;
    const lerp = THREE.MathUtils.lerp;
    const progressDelta = THREE.MathUtils.euclideanModulo(state.progress - previous.progress + 0.5, 1) - 0.5;
    const yawDelta = Math.atan2(Math.sin(state.yaw - previous.yaw), Math.cos(state.yaw - previous.yaw));
    car.position.x = lerp(previous.x, state.x, alpha);
    car.position.z = lerp(previous.z, state.z, alpha);
    car.yaw = previous.yaw + yawDelta * alpha;
    car.speed = lerp(previous.speed, state.speed, alpha);
    car.alive = state.alive;
    car.lapCount = state.laps;
    car.lastProgress = THREE.MathUtils.euclideanModulo(previous.progress + progressDelta * alpha, 1);
    car.updateWheels(dt, state.lastSteer);
    this.syncCarToTrack(car, dt);
  }

  private updateRace(dt: number) {
    const { player, rival, race } = this;
    if (!player || !rival || !race || this.finished) return;

    if (this.lightsPhase) {
      this.lightsTimer += dt;
      if (this.lightsPhase === "red" && this.lightsTimer >= 0.85) {
        this.lightsPhase = "yellow";
        this.lightsTimer = 0;
        this.hud.showStartLights("yellow");
      } else if (this.lightsPhase === "yellow" && this.lightsTimer >= 0.75) {
        this.lightsPhase = "green";
        this.lightsTimer = 0;
        this.hud.showStartLights("green");
      } else if (this.lightsPhase === "green" && this.lightsTimer >= 0.45) {
        this.lightsPhase = null;
        this.hud.hideStartLights();
        this.hud.showBanner("LIGHTS OUT · 1 LAP", 1600);
      }
      return;
    }

    const previousContacts = race.player.state.wallContacts;
    this.impactCooldown = Math.max(0, this.impactCooldown - dt);
    this.raceAccumulator += dt;
    while (this.raceAccumulator >= POLICY_STEP_SECONDS && !race.result) {
      this.saveLapPose(race.player);
      this.saveLapPose(race.rival);
      race.step();
      this.raceAccumulator -= POLICY_STEP_SECONDS;
      this.sessionTime += POLICY_STEP_SECONDS;
    }
    const alpha = race.result ? 1 : this.raceAccumulator / POLICY_STEP_SECONDS;
    this.syncLapCar(player, race.player, dt, alpha);
    this.syncLapCar(rival, race.rival, dt, alpha);
    const hitWall = race.player.state.wallContacts > previousContacts;
    if (hitWall) {
      if (this.sessionTime - this.lastContactTime > 0.35) this.raceImpacts += 1;
      this.lastContactTime = this.sessionTime;
    }
    const contact = race.player.state.lastContact;
    if (contact && hitWall && this.impactCooldown === 0) {
      this.impactCooldown = contact.strength > 0.55 ? 0.32 : 0.13;
      this.chase.addShake(contact.strength * 0.25);
      const { y, pitch } = this.surfacePose(contact.x, contact.z, player.yaw, player.lastProgress);
      this.sparks.burst(contact.x, y + 0.15, contact.z, contact.nx, contact.nz, contact.strength);
      if (contact.strength > 0.5) {
        this.debris?.burst({ ...contact, y, pitch, yaw: player.yaw });
        if (this.introMotion) this.impactEffect?.burst(contact.x, y + 0.36, contact.z, contact.nx, contact.nz, contact.strength);
      }
    }
    this.followCar(player, dt);

    if (!race.result) return;
    this.finished = true;
    const time = (lap: TimedLap) => lap.crossingTime !== null
      ? `${lap.crossingTime.toFixed(3)} s` : lap.done ? "DNF" : "still on track";
    const title = { player: "You win", rival: "Champion wins", tie: "Dead heat", "no-finish": "Race incomplete" }[race.result];
    this.hud.showResult(title, `You ${time(race.player)} · Champion ${time(race.rival)}`, [
      { label: "Rematch", action: "retry-race", primary: true },
      { label: "Watch champion", action: "watch-champ" },
      { label: "Menu", action: "back-menu" },
    ]);
  }

  private updateHud() {
    const training = this.mode === "train";
    const trainer = this.trainer.fast;
    const agents = training ? trainer?.agents : undefined;
    const lead = agents?.[trainer?.leaderIndex ?? 0];
    const drivingCar = this.mode === "race" ? this.player : this.watchCar;
    const displayedScore = agents?.length
      ? Math.max(this.trainer.bestScore, ...agents.map((agent) => agent.score))
      : this.trainer.bestScore;
    const crashLessons = agents?.length
      ? Math.max(...agents.map((agent) => agent.brain.crashBook.lessons.length))
      : 0;

    const race = this.race;
    const activeLap = this.mode === "race" ? race?.player : this.watchLap;
    let gap: number | null = null;
    if (race && this.driveTrack) {
      const track = this.driveTrack;
      const progressAt = (driver: LapState) => {
        const offset = track.surfaceProgress(driver.x, driver.z, driver.progress) - driver.progress;
        return driver.progress + driver.laps + THREE.MathUtils.euclideanModulo(offset + 0.5, 1) - 0.5;
      };
      gap = this.lightsPhase ? 0 : (progressAt(race.player.state) - progressAt(race.rival.state)) * track.totalLength;
      const player = race.player.state;
      const rival = race.rival.state;
      this.hud.updateSectors(player.sectorTimes);
      const sharedSector = Math.min(player.sectorTimes.length, rival.sectorTimes.length) - 1;
      const split = sharedSector < 0 ? null : player.sectorTimes[sharedSector] - rival.sectorTimes[sharedSector];
      this.hud.updateRaceTelemetry(Math.abs(gap) < 1.5 ? 0 : gap > 0 ? 1 : 2,
        Math.min(3, player.sectorTimes.length + 1), split, this.lightsPhase ? 0 : rival.speed,
        this.lightsPhase ? 0 : player.topSpeed, this.raceImpacts,
        player.laps > 0 ? 0 : (1 - player.progress) * track.totalLength,
        player.distanceDriven / Math.max(this.sessionTime, POLICY_STEP_SECONDS),
        this.lightsPhase ? 0 : player.speed - rival.speed);
    }
    if (training && trainer?.observation) {
      const practice = trainer.observation.drivers.reduce((best, car) => Math.min(best, car.bestTime ?? Infinity), Infinity);
      this.hud.updateSwarmTiming(practice, trainer.bestCrossingTime, trainer.paceCleanTrials, trainer.paceTrials);
    }
    this.hud.updateStats({
      generation: this.trainer.generation,
      bestScore: Math.round(displayedScore * 10) / 10,
      bestLap: training && !trainer?.observationDone ? null : this.trainer.bestLapTime,
      validationProgress: training ? this.trainer.validationProgress : null,
      alive: training ? this.trainer.getAliveCount() : 0,
      lap: drivingCar?.lapCount ?? 0,
      timeSec: this.sessionTime,
      speed: this.lightsPhase ? 0 : drivingCar?.speed ?? lead?.speed ?? 0,
      mode: this.mode,
      maxSpeed: DRIVE.maxSpeed,
      throttle: activeLap?.state.lastThrottle,
      brake: activeLap?.state.lastBrake,
      steer: activeLap?.state.lastSteer,
      grade: drivingCar?.pitch,
      learningPhase: training ? trainer?.learningPhase : undefined,
      observed: training && trainer?.observation ? {
        elapsed: trainer.observation.elapsed,
        crashes: trainer.observation.crashCount, cleanLaps: trainer.observation.cleanLaps,
        paceSearch: trainer.chasingBestTime,
        practiceLap: Math.min(MAX_PRACTICE_LAPS,
          1 + trainer.observation.drivers.reduce((most, driver) => Math.max(most, driver.cleanLaps), 0)),
        practiceLimit: MAX_PRACTICE_LAPS,
      } : undefined,
      gap,
      progress: training ? this.trainer.trainingProgress() : undefined,
      lessons: crashLessons,
    });
  }
}
