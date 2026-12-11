import * as THREE from "three";
import { SensorRays } from "../ai/SensorRays";
import { Trainer } from "../ai/Trainer";
import { ChaseCamera } from "../camera/ChaseCamera";
import { Car } from "../car/Car";
import { roadPose } from "../car/RoadPose";
import { CrashSparks } from "../fx/CrashSparks";
import type { JoltDebris } from "../fx/JoltDebris";
import { TrainAura } from "../fx/TrainAura";
import { Input } from "../input/Input";
import { FastTrack } from "../sim/FastTrack";
import { FastTrainer, POLICY_STEP_SECONDS, type TimedLap, type PolicyLap } from "../sim/FastTrainer";
import { DRIVE } from "../sim/driveParams";
import { Race } from "../sim/Race";
import { Track } from "../track/Track";
import { TrackEditor } from "../track/TrackEditor";
import { CURATED_CIRCUITS } from "../track/curatedTracks";
import { DEFAULT_CONTROL_POINTS } from "../track/defaultTrack";
import { elevationForCircuit, proceduralElevation } from "../track/elevation";
import { DEFAULT_THEME, themeForCircuit, type TrackTheme } from "../track/trackThemes";
import { Hud, type GameMode } from "../ui/Hud";

export class Game {
  readonly ready: Promise<void>;
  private renderer: THREE.WebGLRenderer;
  private introCar: Car | null = null;
  private introMotion = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  private scene = new THREE.Scene();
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
  private impactCooldown = 0;
  private raceCamera: "chase" | "cockpit" = "chase";
  private steering = 0;
  private watchCar: Car | null = null;
  private watchLap: PolicyLap | null = null;
  private watchAccumulator = 0;
  private trainingPaused = false;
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
  private leaderPulse = 0;
  private sensorRays = new SensorRays(DRIVE.rayCount);
  private watchCoach = false;
  private learningFocus = 0;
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
    this.scene.add(this.track.meshGroup);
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
      if (e.code === "Space" && this.mode === "train") {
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
      impactEffectsReady: () => self.debris !== null,
      randomTrack: () => self.handleAction("random-track"),
      startEdit: () => self.handleAction("start-edit"),
      startTrain: () => self.handleAction("start-train"),
      fastLearn: () => self.handleAction("fast-learn"),
      isRaceReady: () => self.hasTrainedChampion(),
      trainingProgress: () =>
        self.hasTrainedChampion() ? 1 : self.trainer.trainingProgress(),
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
    this.scene.background = new THREE.Color(theme.sky);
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
    while (this.arenaProps.children.length) {
      const child = this.arenaProps.children[0];
      this.arenaProps.remove(child);
      child.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        if (mesh.material) {
          if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
          else (mesh.material as THREE.Material).dispose();
        }
      });
    }

    this.buildInfieldPark(theme);

    const standMat = new THREE.MeshStandardMaterial({
      color: theme.prop,
      roughness: 0.7,
      metalness: 0.15,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0x1a1e24,
      roughness: 0.55,
      metalness: 0.25,
    });
    const accent = new THREE.MeshStandardMaterial({
      color: theme.accent,
      roughness: 0.45,
      metalness: 0.2,
      emissive: new THREE.Color(theme.accent),
      emissiveIntensity: 0.12,
    });

    for (let i = 0; i < 6; i++) {
      const angle = i * Math.PI / 3 + 0.2;
      const dx = Math.cos(angle);
      const dz = Math.sin(angle);
      const clearance = this.track.width / 2 + 18;
      let radius = 105;
      const nearRoad = () => this.track.samples.some(({ position }) =>
        Math.hypot(dx * radius - position.x, dz * radius - position.z) < clearance,
      );
      while (radius < 240 && nearRoad()) radius += 12;
      if (nearRoad()) continue;

      const stand = new THREE.Mesh(new THREE.BoxGeometry(28, 8, 6), standMat);
      stand.position.set(dx * radius, 3.5, dz * radius);
      stand.lookAt(0, 3.5, 0);
      this.arenaProps.add(stand);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(30, 0.4, 8), roofMat);
      roof.position.set(dx * (radius - 1), 8.2, dz * (radius - 1));
      roof.lookAt(0, 8.2, 0);
      this.arenaProps.add(roof);
    }

    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.35, 4.2, 0.35), standMat);
      post.position.set(Math.cos(ang) * 88, 2.1, Math.sin(ang) * 88);
      this.arenaProps.add(post);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.35, 0.5), accent);
      lamp.position.set(Math.cos(ang) * 88, 4.4, Math.sin(ang) * 88);
      this.arenaProps.add(lamp);
    }
  }

  /** Creative circuit infield — lake, paths, trees, flower beds, plaza. */
  private buildInfieldPark(theme: TrackTheme) {
    const pathMat = new THREE.MeshStandardMaterial({
      color: 0xc4b89a,
      roughness: 0.88,
      metalness: 0.02,
    });
    const waterMat = new THREE.MeshPhysicalMaterial({
      color: 0x2a6a8a,
      roughness: 0.08,
      metalness: 0.15,
      transmission: 0.35,
      transparent: true,
      opacity: 0.92,
    });
    const flowerA = new THREE.MeshStandardMaterial({
      color: 0xe85d4c,
      roughness: 0.55,
      metalness: 0.05,
    });
    const flowerB = new THREE.MeshStandardMaterial({
      color: 0xf2c14e,
      roughness: 0.55,
      metalness: 0.05,
    });
    const flowerC = new THREE.MeshStandardMaterial({
      color: 0xd4e4f7,
      roughness: 0.5,
      metalness: 0.05,
    });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3424, roughness: 0.9 });
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0x2f6b38,
      roughness: 0.85,
      metalness: 0.02,
    });
    const plazaMat = new THREE.MeshStandardMaterial({
      color: 0x8a9098,
      roughness: 0.7,
      metalness: 0.12,
    });
    const hedgeMat = new THREE.MeshStandardMaterial({
      color: 0x245c2e,
      roughness: 0.88,
    });

    // Central lake
    const lake = new THREE.Mesh(new THREE.CircleGeometry(18, 48), waterMat);
    lake.rotation.x = -Math.PI / 2;
    lake.position.y = -0.02;
    this.arenaProps.add(lake);
    const lakeRing = new THREE.Mesh(
      new THREE.RingGeometry(18, 20.5, 48),
      new THREE.MeshStandardMaterial({ color: 0x5a4a32, roughness: 0.9 }),
    );
    lakeRing.rotation.x = -Math.PI / 2;
    lakeRing.position.y = -0.01;
    this.arenaProps.add(lakeRing);

    // Cross paths through the infield
    for (const rot of [0, Math.PI / 2]) {
      const path = new THREE.Mesh(new THREE.PlaneGeometry(72, 3.2), pathMat);
      path.rotation.x = -Math.PI / 2;
      path.rotation.z = rot;
      path.position.y = -0.03;
      this.arenaProps.add(path);
    }
    const ringPath = new THREE.Mesh(new THREE.RingGeometry(28, 31, 64), pathMat);
    ringPath.rotation.x = -Math.PI / 2;
    ringPath.position.y = -0.025;
    this.arenaProps.add(ringPath);

    // Plaza / podium island
    const plaza = new THREE.Mesh(new THREE.CylinderGeometry(7, 7.5, 0.35, 24), plazaMat);
    plaza.position.y = 0.12;
    this.arenaProps.add(plaza);
    const sculpture = new THREE.Mesh(
      new THREE.TorusKnotGeometry(1.6, 0.35, 80, 12),
      new THREE.MeshStandardMaterial({
        color: theme.accent,
        metalness: 0.65,
        roughness: 0.25,
      }),
    );
    sculpture.position.y = 2.4;
    this.arenaProps.add(sculpture);

    // Flower beds
    const beds: [number, number, THREE.Material][] = [
      [-22, -14, flowerA],
      [24, -12, flowerB],
      [-18, 20, flowerC],
      [20, 18, flowerA],
      [0, 34, flowerB],
      [0, -36, flowerC],
    ];
    for (const [x, z, mat] of beds) {
      const bed = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.4, 0.25, 16), hedgeMat);
      bed.position.set(x, 0.05, z);
      this.arenaProps.add(bed);
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2;
        const bloom = new THREE.Mesh(new THREE.SphereGeometry(0.35, 6, 6), mat);
        bloom.position.set(x + Math.cos(ang) * 1.8, 0.45, z + Math.sin(ang) * 1.8);
        this.arenaProps.add(bloom);
      }
    }

    // Tree clusters
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2 + 0.15;
      const rad = 38 + (i % 3) * 6;
      const x = Math.cos(ang) * rad;
      const z = Math.sin(ang) * rad;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 3.2, 6), trunkMat);
      trunk.position.set(x, 1.5, z);
      this.arenaProps.add(trunk);
      const canopy = new THREE.Mesh(new THREE.IcosahedronGeometry(2.2 + (i % 3) * 0.35, 0), canopyMat);
      canopy.position.set(x, 4.0 + (i % 2) * 0.4, z);
      this.arenaProps.add(canopy);
    }

    // Hedge maze arcs near center
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2;
      const hedge = new THREE.Mesh(new THREE.BoxGeometry(8, 1.4, 0.7), hedgeMat);
      hedge.position.set(Math.cos(ang) * 26, 0.6, Math.sin(ang) * 26);
      hedge.lookAt(0, 0.6, 0);
      this.arenaProps.add(hedge);
    }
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
      case "resume-train":
        this.mode = "train";
        this.trainingPaused = false;
        this.hud.hideOverlay();
        this.hud.setMode("train");
        this.editor.setEnabled(false);
        this.setCanvasInteractive(false);
        this.refreshReadyState();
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
        this.chase.reset();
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
        this.trainer.fastLearn = false;
        this.beginTraining(true);
        this.hud.showBanner("FRESH TRAINING — WATCH THE SWARM");
        break;
      case "fast-learn":
        this.trainer.fastLearn = !this.trainer.fastLearn;
        this.hud.setFastLearn(this.trainer.fastLearn);
        this.hud.showBanner(
          this.trainer.fastLearn ? "FAST LEARN ON · MORE SIM STEPS" : "FAST LEARN OFF",
          1800,
        );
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
    this.driveTrack = new FastTrack(this.track.controlPoints, this.track.width);
  }

  private surfacePose(x: number, z: number, yaw: number, progress: number) {
    const track = this.driveTrack;
    if (!track) return this.track.rideAtProgress(progress);
    return roadPose(x, z, yaw, (px, pz) => this.track.heightAtProgress(track.surfaceProgress(px, pz, progress)));
  }

  private syncCarToTrack(car: Car) {
    const { y, pitch } = this.surfacePose(car.position.x, car.position.z, car.yaw, car.lastProgress);
    car.groundY = y;
    car.pitch = pitch;
    car.position.y = y;
    car.syncMesh();
  }

  private selectCircuit(index: number, autoTrain = this.mode !== "edit") {
    this.circuitIndex = index;
    const layout = CURATED_CIRCUITS[index];
    this.hud.setCircuit(layout.name);
    this.track.setElevation(elevationForCircuit(layout.id) ?? proceduralElevation(layout.seed));
    this.editor.resetToDefault(layout.points);
    this.applyTheme(themeForCircuit(layout.id));
    this.trainer.fastLearn = false;
    this.refreshDriveTrack();
    if (autoTrain) this.setMode("train");
  }

  private hasTrainedChampion(): boolean {
    this.trainer.setTrackHash(this.track.hashLayout());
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
        { label: "2 · Watch Training", action: "start-train", primary: true },
        { label: "1 · Build Track", action: "start-edit" },
        { label: "Menu", action: "back-menu" },
      ],
    );
  }

  private beginTraining(forceFresh: boolean) {
    const hash = this.track.hashLayout();
    this.trainer.setTrackHash(hash);
    this.trainer.startForCurrentTrack(this.track.controlPoints, this.track.width, hash, forceFresh);
    this.refreshDriveTrack();
    this.mode = "train";
    this.trainingPaused = false;
    this.hud.hideOverlay();
    this.hud.setMode("train");
    this.editor.setEnabled(false);
    this.setCanvasInteractive(false); // overview only — watch all cars
    this.buildVisualSwarm();
    this.chase.setStyle("swarm");
    this.chase.reset();
    this.hud.setFastLearn(this.trainer.fastLearn);
    this.refreshReadyState();
  }

  setMode(mode: GameMode) {
    this.finished = false;
    this.sessionTime = 0;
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
      this.hud.showBanner("ALL SIMULATIONS · WATCH THE SWARM");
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
      this.chase.update(this.watchCar, 1);
      this.hud.showBanner("LEARNED DRIVER · NO ASSISTS");
      return;
    }

    if (mode === "race") this.startRace();
  }

  private switchRaceCamera() {
    if (this.mode !== "race" || !this.player) return;
    this.raceCamera = this.raceCamera === "chase" ? "cockpit" : "chase";
    this.chase.setStyle(this.raceCamera);
    this.chase.update(this.player, 1);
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
    this.chase.update(this.player, 1);
    this.hud.setRaceCamera(this.raceCamera === "chase" ? "Chase" : "Hood");
    this.hud.showStartLights("red");
  }

  private prepareDebris() {
    if (this.requestedDebris) return;
    this.requestedDebris = true;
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
      const car = new Car(this.colors[i % this.colors.length], 22, 3.1, 16, false);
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
    let leader = trainer.leaderIndex;
    let score = -Infinity;
    for (let i = 0; i < agents.length; i++) {
      const agent = agents[i];
      if (!agent.alive || agent.coach !== this.watchCoach || agent.score <= score) continue;
      score = agent.score;
      leader = i;
    }
    this.learningFocus = leader;
    this.leaderPulse = (this.leaderPulse + 0.08) % (Math.PI * 2);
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
      car.speed = a.speed;
      car.alive = a.alive;
      car.setGhost(!a.alive);
      car.mesh.visible = true;
      const isLeader = i === leader && a.alive;
      car.mesh.scale.setScalar(isLeader ? 1.14 + Math.sin(this.leaderPulse) * 0.04 : 1);
      car.syncMeshFast();
      const fitness = Math.min(1, a.score / bestScore);
      this.trainAura.updateCar(i, a.x, ride.y, a.z, a.alive, isLeader, fitness);
    }

    const lead = agents[leader];
    if (lead?.alive) {
      const reading = lead.telemetry;
      const y = this.track.heightAtProgress(reading.progress);
      this.sensorRays.update(reading.x, y + 0.35, reading.z, reading.yaw, reading.input, (x, z) => {
        const progress = trainer.track.surfaceProgress(x, z, reading.progress);
        return this.track.heightAtProgress(progress) + 0.35;
      });
      this.sensorRays.setVisible(true);
      if (this.frameCount % 6 === 0) this.hud.trainingLab.update(trainer, lead, leader, this.watchCoach);
    } else {
      this.sensorRays.setVisible(false);
    }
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
    if (this.mode === "train" && !this.trainingPaused) this.sessionTime += dt;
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
      if (leader) this.chase.update(leader, dt);
    } else if (this.mode === "watch") {
      this.updateWatch(dt);
    } else if (this.mode === "race") {
      this.updateRace(dt);
    }

    this.updateHud();
    this.renderer.render(this.scene, this.mode === "edit" ? this.editor.camera : this.chase.camera);
  };

  private updateTraining(dt: number) {
    if (this.trainingPaused) return;
    // Adaptive sim steps — Fast Learn multiplies throughput so the bar moves honestly faster
    const frameMs = dt * 1000;
    let steps = frameMs > 28 ? 1 : frameMs > 20 ? 2 : 3;
    if (this.trainer.fastLearn) steps = Math.min(24, steps * 8);
    const result = this.trainer.liveStep(Math.max(1, steps));
    this.syncVisualFromFast();

    if (result.justValidated) {
      this.trainingPaused = true;
      this.refreshReadyState();
      this.hud.showResult(
        "Learned driver ready",
        `The saved model completed an unassisted lap in ${this.trainer.bestLapTime!.toFixed(2)} s of simulation time.`,
        [
          { label: "Watch learned driver", action: "watch-champ", primary: true },
          { label: "Race champion", action: "start-race" },
          { label: "Keep training", action: "resume-train" },
        ],
      );
    } else if (result.generationDone) {
      this.refreshReadyState();
      if (!this.hasTrainedChampion()) {
        this.hud.showBanner(`GEN ${result.generation} · SWARM STILL LEARNING`, 1100);
      }
    }
  }

  private updateWatch(dt: number) {
    const car = this.watchCar;
    const lap = this.watchLap;
    if (!car || !lap || lap.done) return;
    this.watchAccumulator += dt;
    while (this.watchAccumulator >= POLICY_STEP_SECONDS && !lap.done) {
      lap.step();
      this.watchAccumulator -= POLICY_STEP_SECONDS;
    }
    this.sessionTime = lap.state.framesAlive * POLICY_STEP_SECONDS;
    this.syncLapCar(car, lap, dt);
    this.chase.update(car, dt);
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

  private syncLapCar(car: Car, lap: TimedLap, dt = 0) {
    const state = lap.state;
    car.position.x = state.x;
    car.position.z = state.z;
    car.yaw = state.yaw;
    car.speed = state.speed;
    car.alive = state.alive;
    car.lapCount = state.laps;
    car.lastProgress = state.progress;
    car.updateWheels(dt, state.lastSteer);
    this.syncCarToTrack(car);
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
      race.step();
      this.raceAccumulator -= POLICY_STEP_SECONDS;
      this.sessionTime += POLICY_STEP_SECONDS;
    }
    this.syncLapCar(player, race.player, dt);
    this.syncLapCar(rival, race.rival, dt);
    const contact = race.player.state.lastContact;
    if (contact && race.player.state.wallContacts > previousContacts && this.impactCooldown === 0) {
      this.impactCooldown = contact.strength > 0.55 ? 0.32 : 0.13;
      this.chase.addShake(contact.strength * 0.25);
      const { y, pitch } = this.surfacePose(contact.x, contact.z, player.yaw, player.lastProgress);
      this.sparks.burst(contact.x, y + 0.15, contact.z, contact.nx, contact.nz, contact.strength);
      if (contact.strength > 0.5) {
        this.debris?.burst({ ...contact, y, pitch, yaw: player.yaw });
      }
    }
    this.chase.update(player, dt);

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
    const gap = race && this.driveTrack
      ? (race.player.state.progress + race.player.state.laps - race.rival.state.progress - race.rival.state.laps)
        * this.driveTrack.totalLength
      : null;
    this.hud.updateStats({
      generation: this.trainer.generation,
      bestScore: Math.round(displayedScore * 10) / 10,
      bestLap: this.trainer.bestLapTime,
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
      gap,
      progress: training ? this.trainer.trainingProgress() : undefined,
      lessons: crashLessons,
    });
  }
}
