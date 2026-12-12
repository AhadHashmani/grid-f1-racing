import qrcode from "qrcode-generator";
import { loadProfile, loginUrl } from "../profile/Profile";
import type { FastTrainer } from "../sim/FastTrainer";
import { trainingReport } from "./TrainingReport";
import { TrainingLab } from "./TrainingLab";
import { CURATED_CIRCUITS } from "../track/curatedTracks";

export type GameMode = "menu" | "edit" | "train" | "watch" | "race";

export class Hud {
  root: HTMLElement;
  readonly trainingLab: TrainingLab;
  private modeButtons: Record<string, HTMLButtonElement> = {};
  private genEl!: HTMLElement;
  private scoreEl!: HTMLElement;
  private aliveEl!: HTMLElement;
  private timeEl!: HTMLElement;
  private lapEl!: HTMLElement;
  private bestLapEl!: HTMLElement;
  private raceGapEl!: HTMLElement;
  private circuitEl!: HTMLElement;
  private homeRaceEl!: HTMLButtonElement;
  private homePanel!: HTMLElement;
  private circuitsPanel!: HTMLElement;
  private resultPanel!: HTMLElement;
  private speedEl!: HTMLElement;
  private helpEl!: HTMLElement;
  private helpTitle!: HTMLElement;
  private overlay!: HTMLElement;
  private banner!: HTMLElement;
  private editCoach!: HTMLElement;
  private progressEl!: HTMLElement;
  private progressFill!: HTMLElement;
  private learnLabel!: HTMLElement;
  private lessonsEl!: HTMLElement;
  private touchPad!: HTMLElement;
  private raceBtn!: HTMLButtonElement;
  private watchBtn!: HTMLButtonElement;
  private startLights!: HTMLElement;
  private gaugeCluster!: HTMLElement;
  private raceTelemetry!: HTMLElement;
  private raceValues!: HTMLElement[];
  private swarmValues!: HTMLElement[];
  private sectorReadout!: HTMLElement;
  private sectorValues!: HTMLElement[];
  private rpmFill!: HTMLElement;
  private gearEl!: HTMLElement;
  private thrBar!: HTMLElement;
  private brkBar!: HTMLElement;
  private steerBar!: HTMLElement;
  private onMode: ((mode: GameMode) => void) | null = null;
  private onAction: ((action: string) => void) | null = null;
  private onTouch: ((control: "forward" | "left" | "right" | "brake", down: boolean) => void) | null =
    null;
  private trainedReady = false;

  constructor(parent: HTMLElement) {
    this.root = document.createElement("div");
    this.root.id = "ui";
    parent.appendChild(this.root);
    this.renderShell();
    this.trainingLab = new TrainingLab(this.root);
    this.root.addEventListener("click", (event) => {
      const button = (event.target as HTMLElement | null)?.closest("button");
      if (!button || button.disabled) return;
      const { action, mode } = button.dataset;
      if (action === "show-circuits") {
        this.showCircuits();
      } else if (action === "close-circuits") {
        this.closeCircuits();
      } else if (action) {
        if (action.startsWith("circuit:")) this.hideOverlay();
        this.onAction?.(action);
      } else if (mode) {
        this.onMode?.(mode as GameMode);
      }
    });
    this.root.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !this.circuitsPanel.hidden) this.closeCircuits();
    });
  }

  setHandlers(
    onMode: (mode: GameMode) => void,
    onAction: (action: string) => void,
    onTouch?: (control: "forward" | "left" | "right" | "brake", down: boolean) => void,
  ) {
    this.onMode = onMode;
    this.onAction = onAction;
    this.onTouch = onTouch ?? null;
  }

  /** Call whenever a champion exists for the current track. */
  setTrainedReady(ready: boolean) {
    this.trainedReady = ready;
    for (const button of [this.raceBtn, this.watchBtn, this.homeRaceEl]) {
      button.disabled = !ready;
      button.classList.toggle("locked", !ready);
      button.title = ready ? "" : "Unlocks after a clean learned lap";
    }
    this.root.querySelector<HTMLElement>("#home-race-hint")!.hidden = ready;
  }

  private renderLogin() {
    const profile = loadProfile();
    this.root.querySelector("#login-name")!.textContent = profile.name;
    const qr = qrcode(0, "M");
    qr.addData(loginUrl(profile));
    qr.make();
    this.root.querySelector("#login-qr")!.innerHTML = qr.createSvgTag({ cellSize: 3, margin: 2, scalable: true });
  }

  setCircuit(name: string) {
    this.circuitEl.textContent = name;
  }

  setRaceCamera(name: "Chase" | "Hood") {
    const button = this.root.querySelector<HTMLButtonElement>('[data-action="switch-camera"]');
    if (button) button.textContent = `Camera · ${name}`;
  }

  setAutoRace(on: boolean, remaining: number | null) {
    const countdown = this.root.querySelector("#report-countdown");
    if (countdown) countdown.textContent = remaining === null ? "Auto race paused" : `Race starts in ${Math.ceil(remaining)} s`;
    const hold = this.root.querySelector<HTMLButtonElement>('[data-action="hold-report"]');
    if (hold) hold.hidden = remaining === null;
    const button = this.root.querySelector<HTMLButtonElement>('[data-action="auto-race"]');
    if (!button) return;
    button.setAttribute("aria-pressed", String(on));
    const label = remaining === null ? "Auto race" : `Race in ${Math.ceil(remaining)}s · Cancel`;
    if (button.textContent !== label) button.textContent = label;
  }

  setFastLearn(on: boolean) {
    const btn = this.root.querySelector("#btn-fast-learn") as HTMLButtonElement | null;
    if (!btn) return;
    btn.classList.toggle("primary", on);
    btn.textContent = on ? "Playback 4×" : "Playback 1×";
    btn.setAttribute("aria-pressed", String(on));
    btn.title = on ? "Switch to real-time playback" : "Switch to accelerated playback";
  }

  setPlaybackSpeed(speed: number, impact: boolean) {
    const label = this.root.querySelector("#playback-speed");
    const text = impact ? "Wall hit · 1×" : `${speed}× speed`;
    if (label && label.textContent !== text) label.textContent = text;
  }

  private renderShell() {
    this.root.innerHTML = `
      <div class="top-bar">
        <div class="brand">
          <div class="brand-line"><span class="brand-mark">GRID</span><span class="circuit-name" id="active-circuit">Monza</span></div>
          <div class="cockpit-telemetry top-telemetry" id="stats">
            <div class="tel-cell train-stat">
              <div class="tel-label">Live laps</div>
              <div class="tel-value" id="stat-gen">1</div>
            </div>
            <div class="tel-cell train-stat">
              <div class="tel-label">Cars alive</div>
              <div class="tel-value" id="stat-alive">0</div>
            </div>
            <div class="tel-cell train-stat">
              <div class="tel-label">Best fitness</div>
              <div class="tel-value" id="stat-score">0</div>
            </div>
            <div class="tel-cell validated-stat">
              <div class="tel-label">Validated lap</div>
              <div class="tel-value" id="stat-best-lap">—</div>
            </div>
            <div class="tel-cell drive-stat">
              <div class="tel-label">Completed laps</div>
              <div class="tel-value" id="stat-lap">0</div>
            </div>
            <div class="tel-cell race-stat">
              <div class="tel-label">Champion gap</div>
              <div class="tel-value" id="stat-gap">Level</div>
            </div>
            <div class="tel-cell time-stat">
              <div class="tel-label">Session time</div>
              <div class="tel-value amber" id="stat-time">00:00.0</div>
            </div>
          </div>
        </div>
        <div class="top-controls">
          <nav class="mode-bar" id="mode-bar" aria-label="Game mode">
            <button type="button" data-mode="edit">Build</button>
            <button type="button" data-mode="train">Train</button>
            <button type="button" data-mode="watch" aria-label="Watch learned driver" id="btn-watch">Watch</button>
            <button type="button" data-mode="race" aria-label="Race champion" id="btn-race">Race</button>
          </nav>
          <div class="cockpit-actions top-actions" id="cockpit-actions"></div>
          <aside class="swarm-timing" aria-label="Swarm timing">
            <div><span>Best practice</span><strong>—</strong></div>
            <div><span>Best clean trial</span><strong>—</strong></div>
            <div><span>Trial success</span><strong>—</strong></div>
          </aside>
        </div>
        <div class="learn-meter hidden" id="learn-meter">
          <div class="learn-meter-top">
            <span id="learn-label">Swarm lap progress</span>
            <span><span id="playback-speed">1× speed</span> · <span id="stat-lessons">0 wall hits</span></span>
          </div>
          <div class="learn-track" id="learn-progress" role="progressbar" aria-labelledby="learn-label" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
            <div class="learn-fill" id="learn-fill"></div>
          </div>
        </div>
        <div class="race-banner" id="banner" role="status"></div>
      </div>

      <div class="edit-coach hidden" id="edit-coach">
        <p>Drag the orange points to reshape the circuit.</p>
        <div class="edit-coach-actions">
          <div class="edit-coach-secondary">
            <button type="button" class="action-btn" data-action="random-track" id="btn-edit-random">Random</button>
            <button type="button" class="action-btn" data-action="next-circuit" id="btn-edit-next">Next</button>
            <button type="button" class="action-btn" data-action="show-circuits">Circuits</button>
            <button type="button" class="action-btn" data-action="reset-track">Reset</button>
          </div>
          <button type="button" class="action-btn primary" data-action="start-train" id="btn-edit-train">Train on this track</button>
        </div>
      </div>


      <!-- Full-width F1 wheel / first-person dash -->
      <aside class="race-telemetry hidden" id="race-telemetry" aria-label="Driver telemetry">
        <div><span>Position</span><strong id="race-position">—</strong></div>
        <div><span>Sector</span><strong id="race-sector">—</strong></div>
        <div><span>Split vs bot</span><strong id="race-split">—</strong></div>
        <div><span>Bot speed</span><strong id="race-bot-speed">—</strong></div>
        <div><span>Top speed</span><strong id="race-top-speed">—</strong></div>
        <div><span>Wall touches</span><strong id="race-contacts">0</strong></div>
        <div><span>Lap distance left</span><strong>—</strong></div>
        <div><span>Average speed</span><strong>—</strong></div>
        <div><span>Speed vs bot</span><strong>—</strong></div>
      </aside>
      <aside class="race-sectors" aria-label="Your sector times">
        <span>Your sectors</span>
        <dl><div><dt>S1</dt><dd>—</dd></div><div><dt>S2</dt><dd>—</dd></div><div><dt>S3</dt><dd>—</dd></div></dl>
      </aside>
      <div class="gauge-cluster hidden" id="gauge-cluster">
        <div class="fpv-frame" aria-hidden="true"></div>
        <div class="wheel-dash">
          <div class="wheel-body">
            <div class="wheel-grip left">
              <div class="touch-pad" id="touch-pad">
                <button type="button" class="touch-btn" data-touch="left" aria-label="Steer left">◀</button>
                <div class="touch-col">
                  <button type="button" class="touch-btn" data-touch="forward" aria-label="Accelerate">▲</button>
                  <button type="button" class="touch-btn brake" data-touch="brake" aria-label="Brake">▼</button>
                </div>
                <button type="button" class="touch-btn" data-touch="right" aria-label="Steer right">▶</button>
              </div>
            </div>
            <div class="wheel-screen">
              <div class="rpm-strip" id="rpm-strip"><div class="rpm-fill" id="rpm-fill"></div></div>
              <div class="wheel-main">
                <div class="wheel-pedals">
                  <div class="wheel-pedal">
                    <span>THR</span>
                    <div class="pedal-track flat"><div class="pedal-fill thr" id="thr-bar"></div></div>
                  </div>
                  <div class="wheel-pedal">
                    <span>BRK</span>
                    <div class="pedal-track flat"><div class="pedal-fill brk" id="brk-bar"></div></div>
                  </div>
                </div>
                <div class="wheel-center">
                  <div class="gear-value" id="stat-gear">READY</div>
                  <div class="speedo-readout">
                    <div class="num" id="stat-speed">0</div>
                    <div class="unit">km/h</div>
                  </div>
                </div>
                <div class="wheel-pedal">
                  <span>STEER</span>
                  <div class="pedal-track steer-track" aria-hidden="true"><div class="steer-fill" id="steer-bar"></div></div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="cockpit" id="cockpit">
        <div class="cockpit-rail">
          <div class="cockpit-center">
            <div class="cockpit-hint" id="help">
              <div class="cockpit-hint-title" id="help-title">GRID</div>
              <ul>
                <li>Build · Train · Race</li>
              </ul>
            </div>
          </div>
        </div>
      </div>

      <div class="start-lights" id="start-lights" aria-hidden="true">
        <div class="start-lights-gantry">
          <div class="start-light" data-tone="red"></div>
          <div class="start-light" data-tone="yellow"></div>
          <div class="start-light" data-tone="green"></div>
        </div>
        <div class="start-lights-label" id="start-lights-label" role="status">WAIT</div>
        <div class="race-controls-hint">WASD / arrows or touch controls · C to switch cameras</div>
      </div>

      <div class="overlay visible" id="overlay">
        <div class="overlay-card" id="home-panel">
          <h1>GRID</h1>
          <p class="overlay-lead">Train neural drivers, then race the quickest model.</p>
          <div class="overlay-actions overlay-actions-stack">
            <button type="button" class="action-btn primary action-btn-xl" data-action="start-train">Watch the cars learn</button>
            <button type="button" class="action-btn" data-action="show-circuits">Choose a circuit</button>
            <button type="button" class="action-btn" data-action="start-edit">Shape the track</button>
            <button type="button" class="action-btn ghost" data-action="start-race" id="home-race">Race champion</button>
          </div>
          <div class="login-card" id="login-card">
            <div class="login-qr" id="login-qr" role="img" aria-label="QR code to sign in on a phone"></div>
            <div class="login-text">
              <strong id="login-name"></strong>
              <span>Signed in · applies to every mode</span>
              <small>Scan with your phone to sign in there as the same driver.</small>
            </div>
          </div>
          <p class="overlay-note" id="home-race-hint">Race unlocks after the learned driver completes a clean lap.</p>
        </div>
        <div class="overlay-card" id="circuits-panel" hidden>
          <h1>Choose a circuit</h1>
          <div class="circuit-grid">
            ${CURATED_CIRCUITS.map(({ id, name }) => `<button type="button" class="action-btn" data-action="circuit:${id}">${name}</button>`).join("")}
          </div>
          <button type="button" class="action-btn" data-action="close-circuits">Back</button>
        </div>
        <div class="overlay-card" id="result-panel" hidden></div>
      </div>
    `;

    this.genEl = this.root.querySelector("#stat-gen")!;
    this.scoreEl = this.root.querySelector("#stat-score")!;
    this.aliveEl = this.root.querySelector("#stat-alive")!;
    this.timeEl = this.root.querySelector("#stat-time")!;
    this.lapEl = this.root.querySelector("#stat-lap")!;
    this.bestLapEl = this.root.querySelector("#stat-best-lap")!;
    this.raceGapEl = this.root.querySelector("#stat-gap")!;
    this.circuitEl = this.root.querySelector("#active-circuit")!;
    this.homePanel = this.root.querySelector("#home-panel")!;
    this.renderLogin();
    this.circuitsPanel = this.root.querySelector("#circuits-panel")!;
    this.resultPanel = this.root.querySelector("#result-panel")!;
    this.homeRaceEl = this.root.querySelector("#home-race")!;
    this.speedEl = this.root.querySelector("#stat-speed")!;
    this.helpEl = this.root.querySelector("#help")!;
    this.helpTitle = this.root.querySelector("#help-title")!;
    this.overlay = this.root.querySelector("#overlay")!;
    this.banner = this.root.querySelector("#banner")!;
    this.editCoach = this.root.querySelector("#edit-coach")!;
    this.progressEl = this.root.querySelector("#learn-meter")!;
    this.progressFill = this.root.querySelector("#learn-fill")!;
    this.learnLabel = this.root.querySelector("#learn-label")!;
    this.lessonsEl = this.root.querySelector("#stat-lessons")!;
    this.touchPad = this.root.querySelector("#touch-pad")!;
    this.raceBtn = this.root.querySelector("#btn-race")!;
    this.watchBtn = this.root.querySelector("#btn-watch")!;
    this.startLights = this.root.querySelector("#start-lights")!;
    this.gaugeCluster = this.root.querySelector("#gauge-cluster")!;
    this.raceTelemetry = this.root.querySelector("#race-telemetry")!;
    this.raceValues = [...this.raceTelemetry.querySelectorAll("strong")];
    this.swarmValues = [...this.root.querySelectorAll<HTMLElement>(".swarm-timing strong")];
    this.sectorReadout = this.root.querySelector(".race-sectors")!;
    this.sectorValues = [...this.sectorReadout.querySelectorAll<HTMLElement>("dd")];
    this.rpmFill = this.root.querySelector("#rpm-fill")!;
    this.gearEl = this.root.querySelector("#stat-gear")!;
    this.thrBar = this.root.querySelector("#thr-bar")!;
    this.brkBar = this.root.querySelector("#brk-bar")!;
    this.steerBar = this.root.querySelector("#steer-bar")!;

    this.root.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((btn) => {
      this.modeButtons[btn.dataset.mode!] = btn;
    });
    this.bindTouch();
  }

  private bindTouch() {
    this.root.querySelectorAll<HTMLElement>("[data-touch]").forEach((el) => {
      if ((el as HTMLElement & { __touchBound?: boolean }).__touchBound) return;
      (el as HTMLElement & { __touchBound?: boolean }).__touchBound = true;
      const control = el.dataset.touch as "forward" | "left" | "right" | "brake";
      const down = (e: Event) => {
        e.preventDefault();
        this.onTouch?.(control, true);
      };
      const up = (e: Event) => {
        e.preventDefault();
        this.onTouch?.(control, false);
      };
      el.addEventListener("pointerdown", down);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointerleave", up);
      el.addEventListener("pointercancel", up);
    });
  }

  private showCircuits() {
    this.homePanel.hidden = true;
    this.resultPanel.hidden = true;
    this.circuitsPanel.hidden = false;
    this.setOverlayVisible(true);
  }

  private closeCircuits() {
    this.circuitsPanel.hidden = true;
    if (this.root.dataset.mode === "menu") {
      this.homePanel.hidden = false;
      this.setOverlayVisible(true);
      this.homePanel.querySelector<HTMLButtonElement>('[data-action="show-circuits"]')?.focus();
    } else {
      this.hideOverlay();
      this.editCoach.querySelector<HTMLButtonElement>('[data-action="show-circuits"]')?.focus();
    }
  }

  setMode(mode: GameMode) {
    this.root.dataset.mode = mode;
    this.trainingLab.show(mode === "train");
    Object.entries(this.modeButtons).forEach(([key, btn]) => {
      btn.classList.toggle("active", key === mode);
      if (key === mode) btn.setAttribute("aria-current", "true");
      else btn.removeAttribute("aria-current");
    });
    this.homePanel.hidden = mode !== "menu";
    this.circuitsPanel.hidden = true;
    this.resultPanel.hidden = true;
    this.setOverlayVisible(mode === "menu");
    this.editCoach.classList.toggle("hidden", mode !== "edit");
    this.progressEl.classList.toggle("hidden", mode !== "train");
    this.touchPad.classList.toggle("hidden", mode !== "race");
    this.gaugeCluster.classList.toggle("hidden", mode !== "race" && mode !== "watch");
    this.raceTelemetry.classList.toggle("hidden", mode !== "race");
    this.root.classList.toggle("mode-edit", mode === "edit");
    this.root.classList.toggle("mode-race", mode === "race");
    this.root.classList.toggle("mode-watch", mode === "watch");
    this.root.classList.toggle("mode-train", mode === "train");
    this.root.classList.toggle("fpv-hud", mode === "race" || mode === "watch");
    this.refreshCockpitActions(mode);

    if (mode === "train") {
      this.helpTitle.textContent = "SWARM";
      this.helpEl.querySelector("li")!.textContent =
        "The swarm learns with coaching. Watch and Race unlock after the network drives a clean lap on its own.";
    }
  }

  private refreshCockpitActions(mode: GameMode) {
    const host = this.root.querySelector("#cockpit-actions")!;
    if (mode === "train") {
      host.innerHTML = `
        <button type="button" class="wheel-btn" data-action="next-circuit">Next track</button>
        <button type="button" class="wheel-btn" data-action="fast-learn" id="btn-fast-learn" aria-pressed="false">Fast learn</button>
        <button type="button" class="wheel-btn" data-action="auto-race" aria-pressed="true">Auto race</button>
        <button type="button" class="wheel-btn" data-action="retrain-fresh">Restart training</button>
        <button type="button" class="wheel-btn" data-action="back-menu">Menu</button>
      `;
    } else if (mode === "race" || mode === "watch") {
      host.innerHTML = `
        ${mode === "race" ? `
          <button type="button" class="wheel-btn" data-action="switch-camera" aria-keyshortcuts="C">Camera · Chase</button>
          <button type="button" class="wheel-btn" data-action="retry-race">Restart</button>` : ""}
        <button type="button" class="wheel-btn" data-action="back-menu">Menu</button>
      `;
    } else {
      host.innerHTML = mode === "edit" ? '<button type="button" class="wheel-btn" data-action="back-menu">Menu</button>' : "";
    }
  }

  updateRaceTelemetry(position: number, sector: number, split: number | null, botSpeed: number, topSpeed: number,
    contacts: number, remaining: number, average: number, speedDelta: number) {
    const values = [position === 0 ? "Level" : `${position} / 2`, `${sector} / 3`,
      split === null ? "—" : `${split > 0 ? "+" : ""}${split.toFixed(2)} s`,
      `${Math.round(botSpeed * 3.6)} km/h`, `${Math.round(topSpeed * 3.6)} km/h`, String(contacts),
      `${Math.round(remaining)} m`, `${Math.round(average * 3.6)} km/h`,
      `${speedDelta > 0.14 ? "+" : ""}${Math.round(speedDelta * 3.6)} km/h`];
    this.raceValues.forEach((node, i) => { if (node.textContent !== values[i]) node.textContent = values[i]; });
  }

  updateSectors(splits: readonly number[]) {
    this.sectorValues.forEach((node, i) => {
      const split = splits[i];
      const label = split === undefined ? "—" : `${(split - (splits[i - 1] ?? 0)).toFixed(2)} s`;
      if (node.textContent !== label) node.textContent = label;
    });
  }

  updateSwarmTiming(practice: number, best: number | null, clean: number, trials: number) {
    const values = [Number.isFinite(practice) ? `${practice.toFixed(2)} s` : "—",
      best === null ? "—" : `${best.toFixed(2)} s`, trials ? `${clean} / ${trials}` : "—"];
    this.swarmValues.forEach((node, i) => { if (node.textContent !== values[i]) node.textContent = values[i]; });
  }

  updateStats(opts: {
    generation: number;
    bestScore: number;
    bestLap: number | null;
    validationProgress: number | null;
    alive: number;
    lap: number;
    timeSec: number;
    speed: number;
    mode: GameMode;
    progress?: number;
    gap: number | null;
    lessons?: number;
    maxSpeed?: number;
    throttle?: number;
    brake?: number;
    steer?: number;
    grade?: number;
    learningPhase?: "swarm" | "imitation" | "validation";
    observed?: { elapsed: number; complete: boolean; crashes: number; cleanLaps: number; paceSearch: boolean };
  }) {
    this.genEl.textContent = String(opts.observed?.cleanLaps ?? opts.generation);
    this.scoreEl.textContent = String(opts.bestScore);
    this.aliveEl.textContent = String(opts.alive);
    this.lapEl.textContent = opts.mode === "race" ? `${opts.lap} / 1` : String(opts.lap);
    if (opts.gap !== null) {
      const distance = Math.round(Math.abs(opts.gap));
      this.raceGapEl.textContent = distance < 2
        ? "Level"
        : `${distance} m ${opts.gap > 0 ? "ahead" : "behind"}`;
    }
    this.bestLapEl.textContent = opts.bestLap == null ? "—" : `${opts.bestLap.toFixed(1)} s`;
    this.timeEl.textContent = formatTime(opts.timeSec);
    const kmh = Math.round(Math.abs(opts.speed) * 3.6);
    this.speedEl.textContent = String(kmh);
    this.updateGauges({
      grade: opts.grade ?? 0,
      speed: opts.speed,
      maxSpeed: opts.maxSpeed ?? 48,
      throttle: opts.throttle ?? 0,
      brake: opts.brake ?? 0,
      steer: opts.steer ?? 0,
    });
    if (opts.mode === "train" && opts.progress != null) {
      const validating = opts.learningPhase === "validation";
      const progress = this.trainedReady ? 1 : opts.observed ? opts.progress : opts.validationProgress ?? opts.progress;
      const pct = Math.round(Math.max(0, Math.min(1, progress)) * 100);
      this.progressFill.style.width = `${pct}%`;
      this.root.querySelector("#learn-progress")!.setAttribute("aria-valuenow", String(pct));
      this.learnLabel.textContent = this.trainedReady ? "Driver qualified"
        : opts.observed ? `${opts.observed.elapsed < 3 ? "First look" : opts.observed.complete ? opts.observed.paceSearch ? "Timing faster lines" : "Qualifying the driver" : "Live practice"} · ${Math.floor(opts.observed.elapsed)} s`
        : `${validating ? "Unassisted lap check" : opts.learningPhase === "imitation" ? "Coach examples" : "Swarm lap progress"} · ${pct}%`;
    }
    if (opts.observed) this.lessonsEl.textContent = `${opts.observed.crashes} wall hits`;
    else if (opts.lessons != null) {
      this.lessonsEl.textContent = `${opts.lessons} crash lesson${opts.lessons === 1 ? "" : "s"}`;
    }
  }

  private updateGauges(opts: {
    grade: number;
    speed: number;
    maxSpeed: number;
    throttle: number;
    brake: number;
    steer: number;
  }) {
    if (!this.gaugeCluster || this.gaugeCluster.classList.contains("hidden")) return;
    const norm = Math.min(1, Math.abs(opts.speed) / Math.max(1, opts.maxSpeed));
    this.rpmFill.style.width = `${Math.round(norm * 100)}%`;
    const thr = `${Math.round(Math.max(0, Math.min(1, opts.throttle)) * 100)}%`;
    const brk = `${Math.round(Math.max(0, Math.min(1, opts.brake)) * 100)}%`;
    this.thrBar.style.width = thr;
    this.thrBar.style.height = "100%";
    this.brkBar.style.width = brk;
    this.brkBar.style.height = "100%";
    const slope = Math.round(Math.tan(opts.grade) * 100);
    this.gearEl.textContent = slope === 0 ? "FLAT" : `${slope > 0 ? "+" : ""}${slope}% GRADE`;
    const steer = Math.max(-1, Math.min(1, opts.steer)) * 50;
    this.steerBar.style.insetInlineStart = `${50 - Math.max(0, steer)}%`;
    this.steerBar.style.width = `${Math.abs(steer)}%`;

  }

  showBanner(text: string, ms = 2600) {
    this.banner.textContent = text;
    this.banner.classList.add("show");
    window.clearTimeout((this.banner as HTMLElement & { __hide?: number }).__hide);
    (this.banner as HTMLElement & { __hide?: number }).__hide = window.setTimeout(
      () => this.banner.classList.remove("show"),
      ms,
    );
  }

  /** F1-style start gantry: red → yellow → green. */
  showStartLights(phase: "red" | "yellow" | "green") {
    this.startLights.classList.add("visible");
    this.startLights.setAttribute("aria-hidden", "false");
    this.startLights.dataset.phase = phase;
    const label = this.startLights.querySelector("#start-lights-label");
    if (label) {
      label.textContent =
        phase === "red" ? "RED" : phase === "yellow" ? "YELLOW" : "GREEN";
    }
  }

  hideStartLights() {
    this.startLights.classList.remove("visible");
    this.startLights.removeAttribute("data-phase");
    this.startLights.setAttribute("aria-hidden", "true");
  }

  showTrainingReport(trainer: FastTrainer) {
    this.showResult("Training report", "", [
      { label: "Race champion", action: "start-race", primary: true },
      { label: "Hold report", action: "hold-report" },
      { label: "Watch champion", action: "watch-champ" },
      { label: "Menu", action: "back-menu" },
    ], trainingReport(trainer));
  }

  showResult(title: string, detail: string, actions: { label: string; action: string; primary?: boolean }[],
    body?: HTMLElement) {
    const heading = document.createElement("h1");
    heading.textContent = title;
    const explanation = document.createElement("p");
    explanation.textContent = detail;
    const buttons = document.createElement("div");
    buttons.className = "overlay-actions";
    for (const { label, action, primary } of actions) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = primary ? "action-btn primary" : "action-btn";
      button.dataset.action = action;
      button.textContent = label;
      buttons.append(button);
    }
    if (body) {
      heading.id = "training-report-title";
      this.resultPanel.setAttribute("role", "dialog");
      this.resultPanel.setAttribute("aria-modal", "true");
      this.resultPanel.setAttribute("aria-labelledby", heading.id);
    } else {
      this.resultPanel.removeAttribute("role");
      this.resultPanel.removeAttribute("aria-modal");
      this.resultPanel.removeAttribute("aria-labelledby");
    }
    this.resultPanel.classList.toggle("report-panel", !!body);
    this.resultPanel.replaceChildren(heading, body ?? explanation, buttons);
    body?.addEventListener("focusin", () => this.onAction?.("hold-report"));
    body?.addEventListener("scroll", () => this.onAction?.("hold-report"), { capture: true, passive: true });
    this.homePanel.hidden = true;
    this.circuitsPanel.hidden = true;
    this.resultPanel.hidden = false;
    this.setOverlayVisible(true);
  }

  private setOverlayVisible(visible: boolean) {
    this.overlay.classList.toggle("visible", visible);
    this.overlay.inert = !visible;
    for (const region of this.root.children) {
      if (region instanceof HTMLElement && region !== this.overlay) region.inert = visible;
    }
    if (visible) {
      requestAnimationFrame(() => {
        if (this.overlay.inert || this.overlay.contains(document.activeElement)) return;
        this.overlay.querySelector<HTMLButtonElement>(".overlay-card:not([hidden]) button:not(:disabled)")?.focus();
      });
    }
  }

  hideOverlay() {
    this.setOverlayVisible(false);
  }
}

function formatTime(sec: number): string {
  const tenths = Math.round(sec * 10);
  const m = Math.floor(tenths / 600);
  const s = (tenths % 600) / 10;
  return `${String(m).padStart(2, "0")}:${s.toFixed(1).padStart(4, "0")}`;
}
