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
  private speedNeedle!: HTMLElement;
  private rpmFill!: HTMLElement;
  private gearEl!: HTMLElement;
  private thrBar!: HTMLElement;
  private brkBar!: HTMLElement;
  private tcLamp!: HTMLElement;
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
          <div class="brand-mark">GR<span>ID</span></div>
          <div class="brand-sub">F1 Neuro Racing</div>
          <div class="cockpit-telemetry top-telemetry" id="stats">
            <div class="tel-cell">
              <div class="tel-label">GEN</div>
              <div class="tel-value" id="stat-gen">1</div>
            </div>
            <div class="tel-cell">
              <div class="tel-label">BEST</div>
              <div class="tel-value accent" id="stat-score">0</div>
            </div>
            <div class="tel-cell">
              <div class="tel-label">STATUS</div>
              <div class="tel-value" id="stat-alive">0</div>
            </div>
            <div class="tel-cell">
              <div class="tel-label">TIME</div>
              <div class="tel-value amber" id="stat-time">00:00.0</div>
            </div>
          </div>
        </div>
        <div class="top-controls">
          <div class="flow-steps" id="flow-steps">
            <span class="step">1 Build</span><span class="step go">2 Train</span><span class="step">3 Race</span>
          </div>
          <div class="mode-bar" id="mode-bar">
            <button type="button" data-mode="edit">1 · Build</button>
            <button type="button" data-mode="train">2 · Watch Sims</button>
            <button type="button" data-mode="watch" class="locked" id="btn-watch">Watch Champ</button>
            <button type="button" data-mode="race" class="locked" id="btn-race">3 · Race</button>
          </div>
          <div class="cockpit-actions top-actions" id="cockpit-actions">
            <button type="button" class="wheel-btn" data-action="next-circuit">NEXT CIRCUIT</button>
            <button type="button" class="wheel-btn primary" data-action="start-train">TRAIN</button>
            <button type="button" class="wheel-btn" data-action="start-race" id="btn-cockpit-race">RACE</button>
          </div>
        </div>
      </div>

      <div class="edit-coach hidden" id="edit-coach">
        <div class="edit-coach-title">Build your track</div>
        <ol>
          <li><strong>Drag</strong> orange balls to bend corners</li>
          <li><strong style="color:#00d2be">Teal</strong> = start / finish</li>
          <li><strong>Random / Next Circuit</strong> (<kbd>R</kbd>) — cycle GP layouts and train</li>
          <li>Or <strong>Train</strong> (<kbd>T</kbd>) on the circuit you built</li>
        </ol>
        <div class="edit-coach-actions">
          <button type="button" class="action-btn primary" data-action="start-train" id="btn-edit-train">Train on This Track</button>
          <div class="edit-coach-secondary">
            <button type="button" class="action-btn" data-action="random-track" id="btn-edit-random">Random Circuit → Train</button>
            <button type="button" class="action-btn" data-action="next-circuit" id="btn-edit-next">Next Circuit</button>
            <button type="button" class="action-btn" data-action="reset-track">Reset</button>
          </div>
        </div>
      </div>

      <div class="learn-meter hidden" id="learn-meter">
        <div class="learn-meter-top">
          <span id="learn-label">Training AI · 0% (fills to 100% when race-ready)</span>
          <span id="stat-lessons">0 lessons</span>
        </div>
        <div class="learn-track">
          <div class="learn-fill" id="learn-fill"></div>
        </div>
      </div>

      <div class="impact-flash" id="impact-flash"></div>

      <!-- F1 wheel / gauge cluster -->
      <div class="gauge-cluster hidden" id="gauge-cluster">
        <div class="rpm-strip" id="rpm-strip">
          <div class="rpm-fill" id="rpm-fill"></div>
        </div>
        <div class="gauge-row">
          <div class="pedal-stack">
            <div class="pedal-label">THR</div>
            <div class="pedal-track"><div class="pedal-fill thr" id="thr-bar"></div></div>
            <div class="pedal-label">BRK</div>
            <div class="pedal-track"><div class="pedal-fill brk" id="brk-bar"></div></div>
            <div class="tc-lamp" id="tc-lamp">TC</div>
          </div>
          <div class="speedo-dial">
            <svg viewBox="0 0 120 120" class="dial-svg" aria-hidden="true">
              <circle cx="60" cy="60" r="52" class="dial-ring" />
              <circle cx="60" cy="60" r="44" class="dial-face" />
              <g class="dial-ticks">
                <line x1="60" y1="12" x2="60" y2="20" />
                <line x1="96" y1="24" x2="90" y2="30" />
                <line x1="108" y1="60" x2="100" y2="60" />
                <line x1="96" y1="96" x2="90" y2="90" />
                <line x1="60" y1="108" x2="60" y2="100" />
                <line x1="24" y1="96" x2="30" y2="90" />
                <line x1="12" y1="60" x2="20" y2="60" />
                <line x1="24" y1="24" x2="30" y2="30" />
              </g>
              <line id="speed-needle" class="dial-needle" x1="60" y1="60" x2="60" y2="22" />
              <circle cx="60" cy="60" r="4" class="dial-hub" />
            </svg>
            <div class="speedo-readout">
              <div class="num" id="stat-speed">0</div>
              <div class="unit">KM/H</div>
            </div>
          </div>
          <div class="gear-stack">
            <div class="gear-label">GEAR</div>
            <div class="gear-value" id="stat-gear">N</div>
            <div class="gear-sub">ERS · MAP</div>
            <div class="ers-pips">
              <span></span><span></span><span></span><span></span><span></span>
            </div>
          </div>
        </div>
      </div>

      <!-- Bottom race HUD: gauges + touch only (telemetry/actions live up top) -->
      <div class="cockpit" id="cockpit">
        <div class="cockpit-rail">
          <div class="cockpit-center">
            <div class="cockpit-hint" id="help">
              <div class="cockpit-hint-title" id="help-title">GRID</div>
              <ul>
                <li><strong>1 Build</strong> · <strong>2 Train</strong> · <strong>3 Race</strong></li>
              </ul>
            </div>
            <div class="touch-pad hidden" id="touch-pad">
              <button type="button" class="touch-btn" data-touch="left">◀</button>
              <div class="touch-col">
                <button type="button" class="touch-btn" data-touch="forward">▲</button>
                <button type="button" class="touch-btn brake" data-touch="brake">▼</button>
              </div>
              <button type="button" class="touch-btn" data-touch="right">▶</button>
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
            <button type="button" class="action-btn primary action-btn-xl" data-action="start-edit">1 · Build Track</button>
            <button type="button" class="action-btn" data-action="start-train">2 · Watch All Sims</button>
            <button type="button" class="action-btn ghost" data-action="start-race">3 · Race (needs train)</button>
          </div>
          <p class="overlay-note">Watch every car train. Race unlocks after a finished lap.</p>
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
    this.speedNeedle = this.root.querySelector("#speed-needle")!;
    this.rpmFill = this.root.querySelector("#rpm-fill")!;
    this.gearEl = this.root.querySelector("#stat-gear")!;
    this.thrBar = this.root.querySelector("#thr-bar")!;
    this.brkBar = this.root.querySelector("#brk-bar")!;
    this.tcLamp = this.root.querySelector("#tc-lamp")!;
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
    this.root.classList.toggle("mode-train", mode === "train");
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
        <button type="button" class="wheel-btn" data-action="next-circuit">NEXT CIRCUIT</button>
        <button type="button" class="wheel-btn" data-action="fast-learn" id="btn-fast-learn">FAST LEARN</button>
        <button type="button" class="wheel-btn" data-action="retrain-fresh">RESTART</button>
        <button type="button" class="wheel-btn" data-action="watch-champ" id="btn-train-watch">CHAMP</button>
        <button type="button" class="wheel-btn primary" data-action="start-race" id="btn-race-now">RACE</button>
      `;
      this.bindButtons();
      this.setFastLearn(false);
      this.setTrainedReady(this.trainedReady);
    } else if (mode === "race") {
      host.innerHTML = `
        <button type="button" class="wheel-btn" data-action="retry-race">RESTART LAP</button>
        <button type="button" class="wheel-btn" data-action="start-train">TRAIN</button>
        <button type="button" class="wheel-btn" data-action="back-menu">MENU</button>
      `;
      this.bindButtons();
    } else if (mode === "edit") {
      host.innerHTML = `
        <button type="button" class="wheel-btn" data-action="next-circuit">NEXT CIRCUIT</button>
        <button type="button" class="wheel-btn" data-action="random-track">RANDOM → TRAIN</button>
        <button type="button" class="wheel-btn primary" data-action="start-train">TRAIN</button>
      `;
      this.bindButtons();
    } else {
      host.innerHTML = `
        <button type="button" class="wheel-btn" data-action="next-circuit">NEXT CIRCUIT</button>
        <button type="button" class="wheel-btn primary" data-action="start-train">TRAIN</button>
        <button type="button" class="wheel-btn" data-action="start-race" id="btn-cockpit-race">RACE</button>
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
    });
    if (opts.progress != null) {
      const pct = Math.max(0, Math.min(100, opts.progress * 100));
      this.progressFill.style.width = `${pct}%`;
      if (opts.mode === "train") {
        if (this.trainedReady || pct >= 100) {
          this.learnLabel.textContent = "100% · Bot fully trained — Race ready";
        } else {
          this.learnLabel.textContent = `Training AI · ${Math.round(pct)}%`;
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
  }) {
    if (!this.gaugeCluster || this.gaugeCluster.classList.contains("hidden")) return;
    const norm = Math.min(1, Math.abs(opts.speed) / Math.max(1, opts.maxSpeed));
    // Needle sweeps ~-120° to +120°
    const angle = -120 + norm * 240;
    this.speedNeedle.setAttribute("transform", `rotate(${angle} 60 60)`);
    this.rpmFill.style.width = `${Math.round(norm * 100)}%`;
    this.thrBar.style.height = `${Math.round(Math.max(0, Math.min(1, opts.throttle)) * 100)}%`;
    this.brkBar.style.height = `${Math.round(Math.max(0, Math.min(1, opts.brake)) * 100)}%`;
    // Fake gear from speed bands
    const gear =
      opts.kmh < 5 ? "N" : opts.kmh < 80 ? "1" : opts.kmh < 140 ? "2" : opts.kmh < 200 ? "3" : opts.kmh < 260 ? "4" : opts.kmh < 320 ? "5" : "6";
    this.gearEl.textContent = gear;
    const tcOn = Math.abs(opts.steer) > 0.25 && norm > 0.4;
    this.tcLamp.classList.toggle("active", tcOn);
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
