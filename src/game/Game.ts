import * as THREE from "three";
import { driveWithFastBrain, senseForDisplay } from "../ai/FastDriver";
import { SensorRays } from "../ai/SensorRays";
import { Trainer } from "../ai/Trainer";
import { ChaseCamera } from "../camera/ChaseCamera";
import { Car } from "../car/Car";
import { CrashSparks } from "../fx/CrashSparks";
import { Input } from "../input/Input";
import type { FastBrain } from "../sim/FastBrain";
import { FastTrack } from "../sim/FastTrack";
import { DRIVE, RACE_DRIVE } from "../sim/driveParams";
import { Track } from "../track/Track";
import { TrackEditor } from "../track/TrackEditor";
import { DEFAULT_CONTROL_POINTS, nextPredestinedLayout } from "../track/defaultTrack";
import { elevationForCircuit, proceduralElevation } from "../track/elevation";
import { DEFAULT_THEME, themeForCircuit, type TrackTheme } from "../track/trackThemes";
import { Hud, type GameMode } from "../ui/Hud";

export class Game {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private chase: ChaseCamera;
  private lastFrameMs = performance.now();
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
  private rivalBrain: FastBrain | null = null;
  private watchCar: Car | null = null;
  private watchBrain: FastBrain | null = null;
  private checkpoints: number[] = [];
  private sessionTime = 0;
  private raceLaps = RACE_DRIVE.laps;
  private finished = false;
  /** Race start lights: red → yellow → green → go. Null when racing. */
  private lightsPhase: "red" | "yellow" | "green" | null = null;
  private lightsTimer = 0;
  private overviewCenter = new THREE.Vector3(0, 0, 0);
  private anim = 0;
  private frameCount = 0;
  private container: HTMLElement;
  private trackDirty = false;
  private leaderPulse = 0;
  private sensorRays = new SensorRays(DRIVE.rayCount);
  private senseBuf = new Float32Array(DRIVE.rayCount);
  /** Same geometry the brains trained on — used for race/watch sensing. */
  private driveTrack: FastTrack | null = null;
  private colors = [0xe10600, 0x00d2be, 0xff8700, 0x3b82f6, 0xa855f7, 0xf43f5e, 0x22c55e, 0xeab308];
  private worldRoot = new THREE.Group();
  private groundMesh: THREE.Mesh | null = null;
  private hemiLight: THREE.HemisphereLight | null = null;
  private sunLight: THREE.DirectionalLight | null = null;
  private arenaProps = new THREE.Group();
  private sparks = new CrashSparks();
  private impactHudCooldown = 0;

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

    this.chase = new ChaseCamera(container.clientWidth / container.clientHeight);
    this.track = new Track(DEFAULT_CONTROL_POINTS);
    this.scene.add(this.track.meshGroup);
    this.scene.add(this.carGroup);
    this.scene.add(this.sensorGroup);
    this.scene.add(this.sparks.group);
    this.sensorGroup.add(this.sensorRays.group);
    // Default Monza elevation
    this.track.setElevation(elevationForCircuit("monza"));

    this.buildWorld();
    this.editor = new TrackEditor(this.scene, this.chase.camera, this.track, this.renderer.domElement);
    this.editor.setOnChange(() => {
      this.checkpoints = this.track.getCheckpointProgresses();
      this.trackDirty = true;
      this.trainer.setTrackHash(this.track.hashLayout());
      this.trainer.champion = null; // layout changed — must retrain
      this.refreshReadyState();
      this.fitOverview();
      if (this.mode === "edit") this.setEditCamera();
    });
    this.editor.setOnSnap(() => {
      this.hud.showBanner("WALLS SNAPPED · CLEAR LAP");
    });
    this.trainer.setTrackHash(this.track.hashLayout());
    this.checkpoints = this.track.getCheckpointProgresses();

    this.hud = new Hud(container);
    this.hud.setHandlers(
      (mode) => this.setMode(mode),
      (action) => this.handleAction(action),
      (control, down) => this.input.setTouch(control, down),
    );
    this.refreshReadyState();

    window.addEventListener("resize", () => this.onResize());
    window.addEventListener("keydown", (e) => {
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
    this.tick();
  }

  /** Playwright / probe harness — read swarm wall clearance without UI clicks. */
  private exposeDebugApi() {
    const self = this;
    (window as unknown as { __grid?: object }).__grid = {
      getMode: () => self.mode,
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
    this.hemiLight = new THREE.HemisphereLight(0x9eb7ff, 0x1a1510, 1.2);
    this.worldRoot.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff2dd, 1.2);
    this.sunLight.position.set(50, 90, 30);
    this.worldRoot.add(this.sunLight);

    this.groundMesh = new THREE.Mesh(
      new THREE.CircleGeometry(260, 64),
      new THREE.MeshStandardMaterial({ color: 0x152012, roughness: 0.95, metalness: 0.02 }),
    );
    this.groundMesh.rotation.x = -Math.PI / 2;
    this.groundMesh.position.y = -0.02;
    this.worldRoot.add(this.groundMesh);
    this.worldRoot.add(this.arenaProps);

    this.applyTheme(DEFAULT_THEME);
  }

  /** Abstract arena lighting + sky for the active circuit theme. */
  private applyTheme(theme: TrackTheme) {
    this.scene.background = new THREE.Color(theme.sky);
    this.scene.fog = new THREE.Fog(theme.fog, theme.fogNear * 1.35, theme.fogFar * 1.55);
    if (this.hemiLight) {
      this.hemiLight.color.setHex(theme.hemiSky);
      this.hemiLight.groundColor.setHex(theme.hemiGround);
    }
    if (this.sunLight) this.sunLight.color.setHex(theme.sun);
    if (this.groundMesh) {
      const mat = this.groundMesh.material as THREE.MeshStandardMaterial;
      mat.color.setHex(theme.ground);
      mat.emissive = new THREE.Color(theme.emissive);
      mat.emissiveIntensity = 0.04;
      mat.needsUpdate = true;
    }
    this.track.setTheme(theme);
    this.rebuildArenaProps(theme);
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

    const mat = new THREE.MeshLambertMaterial({
      color: theme.prop,
      emissive: new THREE.Color(theme.emissive),
      emissiveIntensity: 0.55,
      transparent: true,
      opacity: 0.9,
    });
    const accent = new THREE.MeshLambertMaterial({
      color: theme.accent,
      emissive: new THREE.Color(theme.accent),
      emissiveIntensity: 0.8,
    });

    // Outer monolith ring
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const h = 14 + (i % 3) * 5;
      const tower = new THREE.Mesh(new THREE.BoxGeometry(1.6, h, 1.6), mat);
      tower.position.set(Math.cos(ang) * 98, h * 0.5, Math.sin(ang) * 98);
      tower.rotation.y = ang;
      this.arenaProps.add(tower);

      const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(1.1, 0), accent);
      orb.position.set(Math.cos(ang) * 98, h + 2.2, Math.sin(ang) * 98);
      this.arenaProps.add(orb);
    }

    // Floating geometric discs
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2 + 0.4;
      const disc = new THREE.Mesh(new THREE.TorusGeometry(5.5, 0.18, 6, 32), accent);
      disc.position.set(Math.cos(ang) * 72, 10 + i * 1.4, Math.sin(ang) * 72);
      disc.rotation.set(Math.PI / 2.4, ang, 0.2);
      this.arenaProps.add(disc);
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
    switch (action) {
      case "start-edit":
        this.setMode("edit");
        break;
      case "start-train":
        // Always treat "Train This Track" as a fresh solve on the current layout
        this.trackDirty = true;
        this.setMode("train");
        break;
      case "resume-train":
        this.mode = "train";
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
        this.editor.resetToDefault(DEFAULT_CONTROL_POINTS);
        this.applyTheme(DEFAULT_THEME);
        this.track.setElevation(elevationForCircuit("monza"));
        this.checkpoints = this.track.getCheckpointProgresses();
        this.trackDirty = true;
        this.trainer.setTrackHash(this.track.hashLayout());
        this.trainer.champion = null;
        this.refreshReadyState();
        this.fitOverview();
        this.setEditCamera();
        this.hud.showBanner("TRACK RESET");
        break;
      case "random-track":
      case "next-circuit": {
        // Cycle predestined GP circuits; keep rolling until you like the layout
        this.loadNextCircuit(true);
        break;
      }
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
    this.chase.camera.position.set(this.overviewCenter.x, 155, this.overviewCenter.z + 12);
    this.chase.camera.lookAt(this.overviewCenter.x, 0, this.overviewCenter.z);
    this.chase.camera.updateProjectionMatrix();
  }

  private refreshDriveTrack() {
    this.driveTrack = new FastTrack(this.track.controlPoints, this.track.width);
  }

  /** Follow ribbon height + pitch so hills feel real in the chase cam. */
  private syncCarToTrack(car: Car) {
    car.groundY = this.track.heightAtProgress(car.lastProgress);
    car.pitch = this.track.pitchAtProgress(car.lastProgress);
    car.position.y = car.groundY;
    car.syncMesh();
  }

  /** Next curated grand-prix layout → theme + optional auto-train. */
  private loadNextCircuit(autoTrain: boolean) {
    const layout = nextPredestinedLayout();
    this.editor.resetToDefault(layout.points);
    this.applyTheme(themeForCircuit(layout.id));
    const elev = elevationForCircuit(layout.id) ?? proceduralElevation(layout.id.length * 97);
    this.track.setElevation(elev);
    this.checkpoints = this.track.getCheckpointProgresses();
    this.trackDirty = true;
    this.trainer.setTrackHash(this.track.hashLayout());
    this.trainer.champion = null;
    this.trainer.fastLearn = false;
    this.refreshDriveTrack();
    this.refreshReadyState();
    this.fitOverview();
    this.hud.showBanner(`${layout.name.toUpperCase()} · NEXT CIRCUIT`, 2200);
    if (autoTrain) this.beginTraining(true);
    else if (this.mode === "edit") this.setEditCamera();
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
      "Watch the swarm learn on your track. Race unlocks after a car finishes a full lap.",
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
    this.trackDirty = false;
    this.mode = "train";
    this.hud.hideOverlay();
    this.hud.setMode("train");
    this.editor.setEnabled(false);
    this.setCanvasInteractive(false); // overview only — watch all cars
    this.buildVisualSwarm();
    this.fitOverview();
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
    this.watchBrain = null;
    this.rivalBrain = null;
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

    if (mode === "menu" || mode === "edit") {
      this.fitOverview();
      this.refreshReadyState();
      if (mode === "edit") {
        this.setEditCamera();
        this.setCanvasInteractive(true);
        this.hud.showBanner("DRAG ORANGE BALLS · OR RANDOM");
      }
      if (mode === "menu") {
        this.hud.setMode("menu");
        this.setCanvasInteractive(false);
      }
      return;
    }

    if (mode === "train") {
      this.beginTraining(this.trackDirty);
      this.sensorRays.setVisible(true);
      this.hud.showBanner("ALL SIMULATIONS · WATCH THE SWARM");
      return;
    }

    if (mode === "watch") {
      this.refreshDriveTrack();
      const brain = (this.trainer.champion ?? this.trainer.loadChampionBrain())!;
      this.watchBrain = brain.clone();
      this.watchCar = new Car(0xe10600, DRIVE.maxSpeed, DRIVE.rotSpeed, DRIVE.accel);
      this.watchCar.reset(this.track, 0);
      this.carGroup.add(this.watchCar.mesh);
      this.chase.update(this.watchCar, 1);
      this.hud.showBanner("CHAMPION");
      return;
    }

    if (mode === "race") this.startRace();
  }

  private startRace() {
    this.trainer.setTrackHash(this.track.hashLayout());
    this.refreshDriveTrack();
    const brain = this.trainer.champion ?? this.trainer.loadChampionBrain();
    if (!brain) {
      this.showTrainFirst();
      return;
    }

    // Extra race polish so the champion hits peak pace before lights out
    if (this.trainer.fast) {
      this.trainer.fast.polishChampionForRace(14);
      if (this.trainer.fast.champion) this.trainer.champion = this.trainer.fast.champion.clone();
    }
    this.rivalBrain = (this.trainer.champion ?? brain).clone();

    // Equal top speed — braking and racing line decide the flying lap
    this.player = new Car(
      0xe10600,
      RACE_DRIVE.maxSpeed,
      RACE_DRIVE.rotSpeed,
      RACE_DRIVE.playerAccel,
      true,
      RACE_DRIVE.playerBrakeMult,
    );
    this.rival = new Car(
      0x00d2be,
      RACE_DRIVE.maxSpeed,
      RACE_DRIVE.rotSpeed,
      RACE_DRIVE.rivalAccel,
      true,
      RACE_DRIVE.rivalBrakeMult,
    );
    this.player.reset(this.track, -1);
    this.rival.reset(this.track, 1);
    this.player.speed = 0;
    this.rival.speed = 0;
    this.raceLaps = RACE_DRIVE.laps;
    this.sessionTime = 0;
    this.finished = false;
    this.lightsPhase = "red";
    this.lightsTimer = 0;
    this.carGroup.add(this.player.mesh, this.rival.mesh);
    this.chase.reset();
    this.chase.update(this.player, 1);
    this.hud.showStartLights("red");
  }

  private clearCars() {
    while (this.carGroup.children.length) this.carGroup.remove(this.carGroup.children[0]);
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
    const agents = this.trainer.fast?.agents;
    if (!agents) return;
    const leader = this.trainer.fast?.leaderIndex ?? 0;
    this.leaderPulse = (this.leaderPulse + 0.08) % (Math.PI * 2);

    // Rebuild visuals if population size changed after a generation
    if (this.visualCars.length !== agents.length) {
      this.buildVisualSwarm();
      return;
    }

    // Agents are already wall-clamped in the sim — don't re-project every car every frame
    for (let i = 0; i < this.visualCars.length; i++) {
      const a = agents[i];
      const car = this.visualCars[i];
      if (!a) continue;
      car.position.set(a.x, 0.28, a.z);
      car.yaw = a.yaw;
      car.speed = a.speed;
      car.alive = a.alive;
      car.setGhost(!a.alive);
      car.mesh.visible = true;
      const isLeader = i === leader && a.alive;
      car.mesh.scale.setScalar(isLeader ? 1.1 + Math.sin(this.leaderPulse) * 0.03 : 1);
      car.syncMeshFast();
    }

    // Sensor rays every other frame — big CPU win, still readable
    const lead = agents[leader];
    if (lead?.alive && (this.frameCount & 1) === 0) {
      senseForDisplay(
        lead.x,
        lead.z,
        lead.yaw,
        lead.speed,
        this.track,
        this.senseBuf,
        this.trainer.fast?.track ?? this.driveTrack,
      );
      this.sensorRays.update(lead.x, 0.35, lead.z, lead.yaw, this.senseBuf);
      this.sensorRays.setVisible(true);
    } else if (!lead?.alive) {
      this.sensorRays.setVisible(false);
    }
  }

  private onResize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    this.chase.camera.aspect = w / h;
    this.chase.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private tick = () => {
    requestAnimationFrame(this.tick);
    const now = performance.now();
    const dt = Math.min((now - this.lastFrameMs) / 1000, 0.05);
    this.lastFrameMs = now;
    this.anim += dt;
    // Race clock starts after green — don't count the light sequence
    if (!(this.mode === "race" && this.lightsPhase)) this.sessionTime += dt;
    this.frameCount += 1;

    this.sparks.update(dt);
    if (this.impactHudCooldown > 0) this.impactHudCooldown -= dt;

    if (this.mode === "edit") {
      this.setEditCamera();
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
      this.fitOverviewSoft();
    } else if (this.mode === "watch") {
      this.updateWatch(dt);
    } else if (this.mode === "race") {
      this.updateRace(dt);
    }

    // Soft motion on abstract arena props
    for (let i = 0; i < this.arenaProps.children.length; i++) {
      const obj = this.arenaProps.children[i];
      if (i % 3 === 0) obj.rotation.y += dt * 0.35;
      else if (i % 3 === 1) obj.rotation.z += dt * 0.22;
    }

    this.updateHud();
    this.renderer.render(this.scene, this.chase.camera);
  };

  private fitOverviewSoft() {
    // High wide orbit so every simulation car stays in frame on large GPs
    const r = 168;
    const t = this.anim * 0.06;
    this.chase.camera.position.set(
      this.overviewCenter.x + Math.cos(t) * r * 0.42,
      98,
      this.overviewCenter.z + Math.sin(t) * r * 0.42,
    );
    this.chase.camera.lookAt(this.overviewCenter);
  }

  private updateTraining(dt: number) {
    // Adaptive sim steps — Fast Learn multiplies throughput so the bar moves honestly faster
    const frameMs = dt * 1000;
    let steps = frameMs > 28 ? 1 : frameMs > 20 ? 2 : 3;
    if (this.trainer.fastLearn) steps = Math.min(24, steps * 8);
    const result = this.trainer.liveStep(Math.max(1, steps));
    this.syncVisualFromFast();

    if (result.justLapped) {
      this.refreshReadyState();
      this.hud.showBanner(`LAP DONE · RACE UNLOCKED`, 2200);
      // Progression: bar full → Race is the next step (explicit CTA)
      this.hud.showResult(
        "Champion ready",
        "A bot finished a lap on your track. Race unlocks now — take the wheel or keep watching the swarm.",
        [
          { label: "3 · Race Champion", action: "start-race", primary: true },
          { label: "Keep Watching Sims", action: "resume-train" },
          { label: "Watch Champ", action: "watch-champ" },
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
    if (!this.watchCar || !this.watchBrain) return;
    if (!this.watchCar.alive) {
      this.watchCar.alive = true;
      this.watchCar.setGhost(false);
    }
    driveWithFastBrain(this.watchCar, this.watchBrain, this.track, dt, this.driveTrack, {
      aggression: 0.7,
      keepGoing: true,
    });
    this.syncCarToTrack(this.watchCar);
    this.watchCar.tickCrash(dt);
    this.watchCar.updateRaceProgress(
      this.track,
      this.checkpoints,
      Math.floor(this.sessionTime * 60),
      false,
      true,
    );
    if (this.watchCar.lapCount >= 1) {
      this.watchCar.reset(this.track, 0);
    }
    this.chase.update(this.watchCar, dt);
  }

  private updateRace(dt: number) {
    if (!this.player || !this.rival || this.finished) return;

    // F1 start lights — cars held until green
    if (this.lightsPhase) {
      this.lightsTimer += dt;
      this.syncCarToTrack(this.player);
      if (this.rival) this.syncCarToTrack(this.rival);
      this.chase.update(this.player, dt);
      if (this.lightsPhase === "red" && this.lightsTimer >= RACE_DRIVE.lightRedSec) {
        this.lightsPhase = "yellow";
        this.lightsTimer = 0;
        this.hud.showStartLights("yellow");
      } else if (this.lightsPhase === "yellow" && this.lightsTimer >= RACE_DRIVE.lightYellowSec) {
        this.lightsPhase = "green";
        this.lightsTimer = 0;
        this.hud.showStartLights("green");
        this.hud.showBanner("LIGHTS OUT · 1 LAP", 1800);
      } else if (this.lightsPhase === "green" && this.lightsTimer >= RACE_DRIVE.lightGreenHoldSec) {
        this.lightsPhase = null;
        this.lightsTimer = 0;
        this.sessionTime = 0;
        this.hud.hideStartLights();
      }
      return;
    }

    const controls = this.input.getRacingControls();
    // Sub-step + swept CCD so race mode can't tunnel through barriers
    const moveGuess =
      Math.abs(this.player.speed) * dt + this.player.acceleration * dt * dt;
    const subs = Math.max(1, Math.min(16, Math.ceil(moveGuess / DRIVE.wallStep)));
    const sdt = dt / subs;
    const ft = this.driveTrack;
    for (let s = 0; s < subs; s++) {
      const x0 = this.player.position.x;
      const z0 = this.player.position.z;
      this.player.applyControls(controls, sdt);
      if (ft) {
        const after = ft.resolveMove(
          x0,
          z0,
          this.player.position.x,
          this.player.position.z,
          this.player.lastProgress,
          this.player.yaw,
        );
        this.player.position.x = after.x;
        this.player.position.z = after.z;
        this.player.syncMesh();
        if (after.hit) {
          // Soft bounce — stay on track, never respawn / ghost
          this.player.alive = true;
          this.player.setGhost(false);
          // Keep progress continuous (avoid teleport snaps along the ribbon)
          const dp = Math.abs(after.progress - this.player.lastProgress);
          if (dp < 0.08 || dp > 0.92) this.player.lastProgress = after.progress;
          const wallNx = Math.cos(this.player.yaw + Math.PI * 0.5);
          const wallNz = Math.sin(this.player.yaw + Math.PI * 0.5);
          // Prefer outward normal from lateral sign via sample
          const sample = this.track.sampleAtProgress(this.player.lastProgress);
          const lat =
            (this.player.position.x - sample.position.x) * sample.normal.x +
            (this.player.position.z - sample.position.z) * sample.normal.z;
          const nx = Math.sign(lat || 1) * sample.normal.x;
          const nz = Math.sign(lat || 1) * sample.normal.z;
          const fresh = this.player.applyWallContact(nx || wallNx, nz || wallNz, after.breach);
          if (fresh) {
            this.sparks.burst(
              this.player.position.x,
              this.player.groundY + 0.3,
              this.player.position.z,
              nx,
              nz,
              after.breach ? 1.2 : 0.7,
            );
            this.chase.addShake(after.breach ? 0.85 : 0.4);
            if (this.impactHudCooldown <= 0) {
              this.hud.flashImpact();
              this.impactHudCooldown = 0.35;
            }
          }
          this.player.syncMesh();
        }
      } else if (this.track.resolveWall(this.player.position, this.player.lastProgress)) {
        this.player.alive = true;
        this.player.setGhost(false);
        const sample = this.track.sampleAtProgress(this.player.lastProgress);
        const lat =
          (this.player.position.x - sample.position.x) * sample.normal.x +
          (this.player.position.z - sample.position.z) * sample.normal.z;
        const nx = Math.sign(lat || 1) * sample.normal.x;
        const nz = Math.sign(lat || 1) * sample.normal.z;
        const fresh = this.player.applyWallContact(nx, nz, false);
        if (fresh) {
          this.sparks.burst(
            this.player.position.x,
            this.player.groundY + 0.3,
            this.player.position.z,
            nx,
            nz,
            0.6,
          );
          this.chase.addShake(0.35);
          if (this.impactHudCooldown <= 0) {
            this.hud.flashImpact();
            this.impactHudCooldown = 0.35;
          }
        }
        this.player.syncMesh();
      }
    }
    this.syncCarToTrack(this.player);
    this.player.tickCrash(dt);
    this.player.updateRaceProgress(
      this.track,
      this.checkpoints,
      Math.floor(this.sessionTime * 60),
      false,
      true,
    );

    if (this.rivalBrain && this.rival) {
      if (!this.rival.alive) {
        this.rival.alive = true;
        this.rival.setGhost(false);
      }
      driveWithFastBrain(this.rival, this.rivalBrain, this.track, dt, this.driveTrack, {
        aggression: 0.88,
        keepGoing: true,
      });
      this.syncCarToTrack(this.rival);
      this.rival.tickCrash(dt);
      this.rival.updateRaceProgress(
        this.track,
        this.checkpoints,
        Math.floor(this.sessionTime * 60),
        false,
        true,
      );
    }

    this.chase.update(this.player, dt);

    if (this.player.lapCount >= this.raceLaps || this.rival.lapCount >= this.raceLaps) {
      this.finished = true;
      this.hud.hideStartLights();
      const playerWins =
        this.player.lapCount > this.rival.lapCount ||
        (this.player.lapCount === this.rival.lapCount && this.player.score >= this.rival.score);
      this.hud.showResult(
        playerWins ? "P1" : "P2",
        playerWins
          ? `You took the flying lap in ${this.sessionTime.toFixed(1)}s.`
          : `The ML bot took the lap in ${this.sessionTime.toFixed(1)}s. Retrain or reshape the circuit.`,
        [
          { label: "Rematch", action: "retry-race", primary: true },
          { label: "Train AI", action: "start-train" },
          { label: "Menu", action: "back-menu" },
        ],
      );
    }
  }

  private updateHud() {
    let alive = 0;
    let lap = 0;
    let speed = 0;
    const gen = this.trainer.generation;
    let best = this.trainer.bestScore;

    let progress = 0;
    let lessons = 0;

    if (this.mode === "train") {
      alive = this.trainer.getAliveCount();
      const agents = this.trainer.fast?.agents;
      const lead = agents?.[this.trainer.fast!.leaderIndex];
      lap = lead?.laps ?? 0;
      speed = lead?.speed ?? 0;
      // Honest readiness meter — only hits 100% when Race is actually unlocked
      progress = this.trainer.trainingProgress();
      if (this.hasTrainedChampion()) progress = 1;
      lessons = lead?.brain.crashBook.lessons.length ?? this.trainer.champion?.crashBook.lessons.length ?? 0;
      if (agents?.length) {
        best = Math.max(best, ...agents.map((a) => a.score));
        lessons = Math.max(lessons, ...agents.map((a) => a.brain.crashBook.lessons.length));
      }
    } else if (this.mode === "watch" && this.watchCar) {
      alive = this.watchCar.alive ? 1 : 0;
      lap = this.watchCar.lapCount;
      speed = this.watchCar.speed;
      lessons = this.watchBrain?.crashBook.lessons.length ?? 0;
    } else if (this.mode === "race" && this.player) {
      alive = this.player.alive ? 1 : 0;
      lap = this.player.lapCount;
      speed = this.player.speed;
      best = Math.max(best, this.player.score, this.rival?.score ?? 0);
      lessons = this.rivalBrain?.crashBook.lessons.length ?? 0;
    }

    this.hud.updateStats({
      generation: gen,
      bestScore: Math.round(best * 10) / 10,
      alive,
      lap,
      timeSec: this.sessionTime,
      speed,
      mode: this.mode,
      maxSpeed: this.player?.maxSpeed ?? this.watchCar?.maxSpeed ?? RACE_DRIVE.maxSpeed,
      throttle: this.player?.throttleInput ?? 0,
      brake: this.player?.brakeInput ?? 0,
      steer: this.player?.steerInput ?? 0,
      progress,
      lessons,
    });
  }
}
