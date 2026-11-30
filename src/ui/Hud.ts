export type GameMode = "menu" | "edit" | "train" | "watch" | "race";

export class Hud {
  root: HTMLElement;
  private modeButtons: Record<string, HTMLButtonElement> = {};
  private genEl!: HTMLElement;
  private scoreEl!: HTMLElement;
  private aliveEl!: HTMLElement;
  private timeEl!: HTMLElement;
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
  private stepHint!: HTMLElement;
  private raceBtn!: HTMLButtonElement;
  private watchBtn!: HTMLButtonElement;
  private startLights!: HTMLElement;
  private gaugeCluster!: HTMLElement;
  private rpmFill!: HTMLElement;
  private gearEl!: HTMLElement;
  private thrBar!: HTMLElement;
  private brkBar!: HTMLElement;
  private tcLamp!: HTMLElement;
  private drsLamp!: HTMLElement;
  private ersLamp!: HTMLElement;
  private revLeds!: HTMLElement;
  private wheelDelta!: HTMLElement;
  private impactFlash!: HTMLElement;
  private onMode: ((mode: GameMode) => void) | null = null;
  private onAction: ((action: string) => void) | null = null;
  private onTouch: ((control: "forward" | "left" | "right" | "brake", down: boolean) => void) | null =
    null;
  private lastFireAt = 0;
  private trainedReady = false;

  constructor(parent: HTMLElement) {
    this.root = document.createElement("div");
    this.root.id = "ui";
    parent.appendChild(this.root);
    this.renderShell();
    // Capture on the UI root AND document so automation / odd hit-targets still fire
    this.root.addEventListener("pointerup", this.onRootPointer, true);
    this.root.addEventListener("click", this.onRootPointer, true);
    document.addEventListener("pointerup", this.onDocPointer, true);
    document.addEventListener("click", this.onDocPointer, true);
  }

  setHandlers(
    onMode: (mode: GameMode) => void,
    onAction: (action: string) => void,
    onTouch?: (control: "forward" | "left" | "right" | "brake", down: boolean) => void,
  ) {
    this.onMode = onMode;
    this.onAction = onAction;
    this.onTouch = onTouch ?? null;
    this.bindButtons();
    this.bindTouch();
  }

  /** Call whenever a champion exists for the current track. */
  setTrainedReady(ready: boolean) {
    this.trainedReady = ready;
    this.raceBtn.classList.toggle("locked", !ready);
    this.watchBtn.classList.toggle("locked", !ready);
    this.raceBtn.title = ready ? "Race the trained champion" : "Train the swarm first";
    this.watchBtn.title = ready ? "Watch the champion alone" : "Train the swarm first";
    const trainWatch = this.root.querySelector("#btn-train-watch") as HTMLButtonElement | null;
    if (trainWatch) {
      trainWatch.classList.toggle("locked", !ready);
      trainWatch.title = ready ? "Chase the champion" : "Needs a finished lap first";
    }
    const raceNow = this.root.querySelector("#btn-race-now") as HTMLButtonElement | null;
    if (raceNow) {
      raceNow.classList.toggle("locked", !ready);
      raceNow.disabled = !ready;
      raceNow.title = ready ? "Race the trained champion" : "Wait for the bar to hit 100%";
    }
    const cockpitRace = this.root.querySelector("#btn-cockpit-race") as HTMLButtonElement | null;
    if (cockpitRace) {
      cockpitRace.classList.toggle("locked", !ready);
      cockpitRace.disabled = !ready;
      cockpitRace.title = ready ? "Race the trained champion" : "Train first";
    }
    if (ready) {
      this.learnLabel.textContent = "100% · Bot fully trained — Race ready";
      this.progressFill.style.width = "100%";
    }
    this.updateStepHint();
  }

  setFastLearn(on: boolean) {
    const btn = this.root.querySelector("#btn-fast-learn") as HTMLButtonElement | null;
    if (!btn) return;
    btn.classList.toggle("primary", on);
    btn.textContent = on ? "Fast Learn · ON" : "Fast Learn";
    btn.title = on
      ? "Sim runs ~8× faster — click to return to normal pace"
      : "Speed up the swarm so the training bar fills sooner";
  }

  private updateStepHint() {
    if (!this.stepHint) return;
    this.stepHint.innerHTML = this.trainedReady
      ? `<span class="step done">1 Build</span><span class="step done">2 Train</span><span class="step go">3 Race</span>`
      : `<span class="step">1 Build</span><span class="step go">2 Train</span><span class="step">3 Race</span>`;
  }

  private fireAction(action: string) {
    if (!this.onAction) return;
    const now = performance.now();
    if (now - this.lastFireAt < 160) return;
    this.lastFireAt = now;
    this.onAction(action);
  }

  private fireMode(mode: GameMode) {
    if (!this.onMode) return;
    const now = performance.now();
    if (now - this.lastFireAt < 160) return;
    this.lastFireAt = now;
    this.onMode(mode);
  }

  private handleUiEvent(event: Event): boolean {
    const target = event.target as HTMLElement | null;
    if (!target?.closest) return false;
    // Only handle events that originate inside our UI (or hit a data-* control)
    const actionBtn = target.closest<HTMLElement>("[data-action]");
    if (actionBtn?.dataset.action && this.root.contains(actionBtn)) {
      event.preventDefault();
      event.stopPropagation();
      this.fireAction(actionBtn.dataset.action);
      return true;
    }
    const modeBtn = target.closest<HTMLElement>("[data-mode]");
    if (modeBtn?.dataset.mode && this.root.contains(modeBtn)) {
      event.preventDefault();
      event.stopPropagation();
      this.fireMode(modeBtn.dataset.mode as GameMode);
      return true;
    }
    return false;
  }

  private onRootPointer = (event: Event) => {
    this.handleUiEvent(event);
  };

  private onDocPointer = (event: Event) => {
    // Backup path when the UI root misses the event (pointer-events quirks)
    this.handleUiEvent(event);
  };

  private bindButtons() {
    this.root.querySelectorAll<HTMLElement>("[data-action], [data-mode]").forEach((el) => {
      if ((el as HTMLElement & { __gridBound?: boolean }).__gridBound) return;
      (el as HTMLElement & { __gridBound?: boolean }).__gridBound = true;
      const activate = (event: Event) => {
        event.preventDefault();
        event.stopPropagation();
        const action = el.dataset.action;
        const mode = el.dataset.mode;
        if (action) this.fireAction(action);
        else if (mode) this.fireMode(mode as GameMode);
      };
      el.addEventListener("pointerup", activate);
      el.addEventListener("click", activate);
    });
  }

  private renderShell() {
    this.root.innerHTML = `
      <div class="top-bar">
        <div class="brand">
          <div class="brand-mark">GRID</div>
          <div class="cockpit-telemetry top-telemetry" id="stats">
            <div class="tel-cell">
              <div class="tel-label">Gen</div>
              <div class="tel-value" id="stat-gen">1</div>
            </div>
            <div class="tel-cell">
              <div class="tel-label">Best</div>
              <div class="tel-value accent" id="stat-score">0</div>
            </div>
            <div class="tel-cell">
              <div class="tel-label">Lap</div>
              <div class="tel-value" id="stat-alive">0</div>
            </div>
            <div class="tel-cell">
              <div class="tel-label">Time</div>
              <div class="tel-value amber" id="stat-time">00:00.0</div>
            </div>
          </div>
        </div>
        <div class="top-controls">
          <div class="flow-steps" id="flow-steps">
            <span class="step">Build</span><span class="step go">Train</span><span class="step">Race</span>
          </div>
          <div class="mode-bar" id="mode-bar">
            <button type="button" data-mode="edit">Build</button>
            <button type="button" data-mode="train">Train</button>
            <button type="button" data-mode="watch" class="locked" id="btn-watch">Champ</button>
            <button type="button" data-mode="race" class="locked" id="btn-race">Race</button>
          </div>
          <div class="cockpit-actions top-actions" id="cockpit-actions">
            <button type="button" class="wheel-btn" data-action="next-circuit">Next track</button>
            <button type="button" class="wheel-btn primary" data-action="start-train">Train</button>
            <button type="button" class="wheel-btn" data-action="start-race" id="btn-cockpit-race">Race</button>
          </div>
        </div>
      </div>

      <div class="edit-coach hidden" id="edit-coach">
        <div class="edit-coach-title">Shape the circuit</div>
        <ol>
          <li><strong>Drag</strong> the control points</li>
          <li><strong>Green</strong> marker is start / finish</li>
          <li><kbd>R</kbd> cycles GP layouts</li>
        </ol>
        <div class="edit-coach-actions">
          <button type="button" class="action-btn primary" data-action="start-train" id="btn-edit-train">Train on this track</button>
          <div class="edit-coach-secondary">
            <button type="button" class="action-btn" data-action="random-track" id="btn-edit-random">Random → Train</button>
            <button type="button" class="action-btn" data-action="next-circuit" id="btn-edit-next">Next</button>
            <button type="button" class="action-btn" data-action="reset-track">Reset</button>
          </div>
        </div>
      </div>

      <div class="learn-meter hidden" id="learn-meter">
        <div class="learn-meter-top">
          <span id="learn-label">Training</span>
          <span id="stat-lessons">0 lessons</span>
        </div>
        <div class="learn-track">
          <div class="learn-fill" id="learn-fill"></div>
        </div>
      </div>

      <div class="impact-flash" id="impact-flash"></div>

      <!-- Full-width F1 wheel / first-person dash -->
      <div class="gauge-cluster hidden" id="gauge-cluster">
        <div class="fpv-frame" aria-hidden="true"></div>
        <div class="wheel-dash">
          <div class="rev-leds" id="rev-leds">
            <span></span><span></span><span></span><span></span><span></span>
            <span></span><span></span><span></span><span></span><span></span>
            <span></span><span></span><span></span><span></span><span></span>
          </div>
          <div class="wheel-body">
            <div class="wheel-grip left">
              <div class="touch-pad" id="touch-pad">
                <button type="button" class="touch-btn" data-touch="left">◀</button>
                <div class="touch-col">
                  <button type="button" class="touch-btn" data-touch="forward">▲</button>
                  <button type="button" class="touch-btn brake" data-touch="brake">▼</button>
                </div>
                <button type="button" class="touch-btn" data-touch="right">▶</button>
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
                  <div class="gear-value" id="stat-gear">N</div>
                  <div class="speedo-readout">
                    <div class="num" id="stat-speed">0</div>
                    <div class="unit">km/h</div>
                  </div>
                </div>
                <div class="wheel-flags">
                  <div class="tc-lamp" id="tc-lamp">TC</div>
                  <div class="flag-lamp" id="drs-lamp">DRS</div>
                  <div class="flag-lamp" id="ers-lamp">ERS</div>
                </div>
              </div>
              <div class="wheel-meta">
                <span id="wheel-delta">Δ +0.000</span>
                <span id="wheel-sector">S1</span>
              </div>
            </div>
            <div class="wheel-grip right" aria-hidden="true"></div>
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

      <div class="race-banner" id="banner"></div>

      <div class="start-lights" id="start-lights" aria-hidden="true">
        <div class="start-lights-gantry">
          <div class="start-light" data-tone="red"></div>
          <div class="start-light" data-tone="yellow"></div>
          <div class="start-light" data-tone="green"></div>
        </div>
        <div class="start-lights-label" id="start-lights-label">WAIT</div>
      </div>

      <div class="overlay visible" id="overlay">
        <div class="overlay-card">
          <h1>GR<span>ID</span></h1>
          <div class="overlay-actions overlay-actions-stack">
            <button type="button" class="action-btn primary action-btn-xl" data-action="start-edit">Build track</button>
            <button type="button" class="action-btn" data-action="start-train">Watch training</button>
            <button type="button" class="action-btn ghost" data-action="start-race">Race</button>
          </div>
          <p class="overlay-note">Train until a car finishes a lap, then race the champion.</p>
        </div>
      </div>
    `;

    this.genEl = this.root.querySelector("#stat-gen")!;
    this.scoreEl = this.root.querySelector("#stat-score")!;
    this.aliveEl = this.root.querySelector("#stat-alive")!;
    this.timeEl = this.root.querySelector("#stat-time")!;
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
    this.stepHint = this.root.querySelector("#flow-steps")!;
    this.raceBtn = this.root.querySelector("#btn-race")!;
    this.watchBtn = this.root.querySelector("#btn-watch")!;
    this.startLights = this.root.querySelector("#start-lights")!;
    this.gaugeCluster = this.root.querySelector("#gauge-cluster")!;
    this.rpmFill = this.root.querySelector("#rpm-fill")!;
    this.gearEl = this.root.querySelector("#stat-gear")!;
    this.thrBar = this.root.querySelector("#thr-bar")!;
    this.brkBar = this.root.querySelector("#brk-bar")!;
    this.tcLamp = this.root.querySelector("#tc-lamp")!;
    this.drsLamp = this.root.querySelector("#drs-lamp")!;
    this.ersLamp = this.root.querySelector("#ers-lamp")!;
    this.revLeds = this.root.querySelector("#rev-leds")!;
    this.wheelDelta = this.root.querySelector("#wheel-delta")!;
    this.impactFlash = this.root.querySelector("#impact-flash")!;

    this.root.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((btn) => {
      this.modeButtons[btn.dataset.mode!] = btn;
    });
    this.bindButtons();
    this.bindTouch();
    this.updateStepHint();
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

  setMode(mode: GameMode) {
    Object.entries(this.modeButtons).forEach(([key, btn]) => {
      btn.classList.toggle("active", key === mode);
    });
    this.overlay.classList.toggle("visible", mode === "menu");
    this.editCoach.classList.toggle("hidden", mode !== "edit");
    this.progressEl.classList.toggle("hidden", mode !== "train");
    this.touchPad.classList.toggle("hidden", mode !== "race");
    this.gaugeCluster.classList.toggle("hidden", mode !== "race" && mode !== "watch");
    this.root.classList.toggle("mode-edit", mode === "edit");
    this.root.classList.toggle("mode-race", mode === "race");
    this.root.classList.toggle("mode-watch", mode === "watch");
    this.root.classList.toggle("mode-train", mode === "train");
    this.root.classList.toggle("fpv-hud", mode === "race" || mode === "watch");
    this.root.querySelector(".train-actions")?.remove();
    this.updateStepHint();
    this.refreshCockpitActions(mode);

    const help = this.helpEl.querySelector("ul")!;
    if (mode === "edit") {
      this.helpTitle.textContent = "BUILD";
      help.innerHTML = `<li>Drag · <strong>Next Circuit</strong> · then Train</li>`;
    } else if (mode === "train") {
      this.helpTitle.textContent = "SWARM";
      help.innerHTML = `<li>Watch every car · <strong>Next Circuit</strong> to roll again</li>`;
    } else if (mode === "race") {
      this.helpTitle.textContent = "RACE";
      help.innerHTML = `<li><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> · brake into corners · 1 lap</li>`;
    } else if (mode === "watch") {
      this.helpTitle.textContent = "CHAMP";
      help.innerHTML = `<li>Chase cam on the trained brain</li>`;
    } else {
      this.helpTitle.textContent = "GRID";
      help.innerHTML = `<li><strong>1 Build</strong> · <strong>2 Train</strong> · <strong>3 Race</strong></li>`;
    }
  }

  private refreshCockpitActions(mode: GameMode) {
    const host = this.root.querySelector("#cockpit-actions");
    if (!host) return;
    if (mode === "train") {
      host.innerHTML = `
        <button type="button" class="wheel-btn" data-action="next-circuit">Next track</button>
        <button type="button" class="wheel-btn" data-action="fast-learn" id="btn-fast-learn">Fast learn</button>
        <button type="button" class="wheel-btn" data-action="retrain-fresh">Restart</button>
        <button type="button" class="wheel-btn" data-action="watch-champ" id="btn-train-watch">Champ</button>
        <button type="button" class="wheel-btn primary" data-action="start-race" id="btn-race-now">Race</button>
      `;
      this.bindButtons();
      this.setFastLearn(false);
      this.setTrainedReady(this.trainedReady);
    } else if (mode === "race") {
      host.innerHTML = `
        <button type="button" class="wheel-btn" data-action="retry-race">Restart lap</button>
        <button type="button" class="wheel-btn" data-action="start-train">Train</button>
        <button type="button" class="wheel-btn" data-action="back-menu">Menu</button>
      `;
      this.bindButtons();
    } else if (mode === "edit") {
      host.innerHTML = `
        <button type="button" class="wheel-btn" data-action="next-circuit">Next track</button>
        <button type="button" class="wheel-btn" data-action="random-track">Random → Train</button>
        <button type="button" class="wheel-btn primary" data-action="start-train">Train</button>
      `;
      this.bindButtons();
    } else {
      host.innerHTML = `
        <button type="button" class="wheel-btn" data-action="next-circuit">Next track</button>
        <button type="button" class="wheel-btn primary" data-action="start-train">Train</button>
        <button type="button" class="wheel-btn" data-action="start-race" id="btn-cockpit-race">Race</button>
      `;
      this.bindButtons();
      this.setTrainedReady(this.trainedReady);
    }
  }

  updateStats(opts: {
    generation: number;
    bestScore: number;
    alive: number;
    lap: number;
    timeSec: number;
    speed: number;
    mode: GameMode;
    progress?: number;
    lessons?: number;
    maxSpeed?: number;
    throttle?: number;
    brake?: number;
    steer?: number;
  }) {
    this.genEl.textContent = String(opts.generation);
    this.scoreEl.textContent = String(opts.bestScore);
    this.aliveEl.textContent =
      opts.mode === "race" || opts.mode === "watch"
        ? `Lap ${opts.lap}`
        : `${opts.alive}${opts.lap > 0 ? ` · Lap ${opts.lap}` : ""}`;
    this.timeEl.textContent = formatTime(opts.timeSec);
    const speedScale = opts.mode === "race" || opts.mode === "watch" ? 7.4 : 8.2;
    const kmh = Math.round(Math.abs(opts.speed) * speedScale);
    this.speedEl.textContent = String(kmh);
    this.updateGauges({
      kmh,
      speed: opts.speed,
      maxSpeed: opts.maxSpeed ?? 48,
      throttle: opts.throttle ?? 0,
      brake: opts.brake ?? 0,
      steer: opts.steer ?? 0,
      timeSec: opts.timeSec,
    });
    if (opts.progress != null) {
      const pct = Math.max(0, Math.min(100, opts.progress * 100));
      this.progressFill.style.width = `${pct}%`;
      if (opts.mode === "train") {
        if (this.trainedReady || pct >= 100) {
          this.learnLabel.textContent = "Ready to race";
        } else {
          this.learnLabel.textContent = `Training · ${Math.round(pct)}%`;
        }
      }
    }
    if (opts.lessons != null) {
      this.lessonsEl.textContent = `${opts.lessons} lesson${opts.lessons === 1 ? "" : "s"}`;
    }
  }

  private updateGauges(opts: {
    kmh: number;
    speed: number;
    maxSpeed: number;
    throttle: number;
    brake: number;
    steer: number;
    timeSec?: number;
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
    const gear =
      opts.kmh < 5 ? "N" : opts.kmh < 80 ? "1" : opts.kmh < 140 ? "2" : opts.kmh < 200 ? "3" : opts.kmh < 260 ? "4" : opts.kmh < 320 ? "5" : "6";
    this.gearEl.textContent = gear;
    this.tcLamp.classList.toggle("active", Math.abs(opts.steer) > 0.25 && norm > 0.4);
    this.drsLamp.classList.toggle("active", norm > 0.72 && Math.abs(opts.steer) < 0.2);
    this.ersLamp.classList.toggle("active", opts.throttle > 0.5 && norm > 0.35);
    // LED rev lights — light up left→right with speed
    const leds = this.revLeds.querySelectorAll("span");
    const lit = Math.round(norm * leds.length);
    leds.forEach((led, i) => {
      led.classList.toggle("on", i < lit);
      led.classList.toggle("hot", i >= leds.length - 3 && i < lit);
    });
    if (opts.timeSec != null) {
      const ghost = Math.max(0, opts.timeSec - 42);
      const delta = opts.timeSec - (42 + ghost * 0.15);
      const sign = delta >= 0 ? "+" : "";
      this.wheelDelta.textContent = `Δ ${sign}${delta.toFixed(3)}`;
      this.wheelDelta.classList.toggle("neg", delta < 0);
    }
  }

  /** Brief red flash when the car kisses a wall. */
  flashImpact() {
    this.impactFlash.classList.remove("show");
    // restart animation
    void this.impactFlash.offsetWidth;
    this.impactFlash.classList.add("show");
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

  showResult(title: string, detail: string, actions: { label: string; action: string; primary?: boolean }[]) {
    this.overlay.innerHTML = `
      <div class="overlay-card">
        <h1>${title}</h1>
        <p>${detail}</p>
        <div class="overlay-actions">
          ${actions
            .map(
              (a) =>
                `<button type="button" class="action-btn ${a.primary ? "primary" : ""}" data-action="${a.action}">${a.label}</button>`,
            )
            .join("")}
        </div>
      </div>
    `;
    this.overlay.classList.add("visible");
    this.bindButtons();
  }

  hideOverlay() {
    this.overlay.classList.remove("visible");
  }
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${String(m).padStart(2, "0")}:${s.toFixed(1).padStart(4, "0")}`;
}
