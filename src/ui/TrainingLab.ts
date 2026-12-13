import { DRIVE } from "../sim/driveParams";
import type { AgentState, FastTrainer } from "../sim/FastTrainer";

const featureNames = ["Speed", "Lateral offset", "Alignment", "Turn ahead", "Left/right bias", "Line bearing", "Corner speed"];
const actionNames = ["Throttle", "Steering", "Brake"];
const phases = {
  swarm: "Evolving the swarm",
  imitation: "Learning from coach examples",
  validation: "Testing frozen model with zero coach input",
};

export class TrainingLab {
  private readonly node: HTMLElement;
  private readonly rays: HTMLElement[];
  private readonly neurons: HTMLElement[];
  private readonly features: HTMLElement[];
  private readonly commands: HTMLElement[];
  private readonly status: HTMLElement;
  private readonly metrics: HTMLElement[];
  private readonly focus: HTMLElement;
  private readonly toggle: HTMLButtonElement;
  private readonly driverStats: HTMLElement;
  private readonly model: HTMLElement;
  private readonly incident: HTMLElement;
  private readonly vehicle: HTMLElement[];

  constructor(parent: HTMLElement) {
    this.node = document.createElement("aside");
    this.node.className = "training-lab";
    this.node.hidden = true;
    this.node.innerHTML = `
      <details${matchMedia("(min-width: 701px)").matches ? " open" : ""}>
        <summary>Learning Lab</summary>
        <div class="lab-content">
          <div class="lab-state"></div>
          <dl class="lab-metrics">
            <div><dt>Practice laps</dt><dd id="lab-practice">0</dd></div>
            <div><dt>Coach examples</dt><dd id="lab-examples">0</dd></div>
            <div><dt>Timed trials</dt><dd id="lab-attempts">0</dd></div>
            <div><dt>Coach error</dt><dd id="lab-error" title="Average difference between network commands and the coach’s inputs.">—</dd></div>
          </dl>
          <div class="lab-focus">
            <span id="lab-focus-label">Learner</span>
            <button type="button" class="wheel-btn" data-action="lab-focus">Watch a coach</button>
          </div>
          <p class="lab-model" id="lab-model"></p>
          <p class="lab-driver-stats" id="lab-driver-stats"></p>
          <p class="lab-incident" id="lab-incident"></p>
          <dl class="lab-vehicle">
            <div><dt>Car speed</dt><dd>—</dd></div>
            <div><dt>Forward clearance</dt><dd>—</dd></div>
            <div><dt>Coach blend</dt><dd>—</dd></div>
          </dl>
          <div class="lab-label">21 wall sensors <span>Near wall → Clear</span></div>
          <div class="lab-rays" aria-label="Wall sensor distances">${'<span></span>'.repeat(DRIVE.rayCount)}</div>
          <div class="lab-features">${featureNames.map((name) => `<span>${name} <b>—</b></span>`).join("")}</div>
          <div class="lab-label">24 hidden neurons <span>Negative / positive activation</span></div>
          <div class="lab-neurons" aria-hidden="true">${'<span></span>'.repeat(24)}</div>
          <table class="lab-controls">
            <thead><tr><th scope="col">Control</th><th scope="col">Network</th><th scope="col">Applied</th></tr></thead>
            <tbody>${actionNames.map((name) => `<tr><th scope="row">${name}</th><td>—</td><td>—</td></tr>`).join("")}</tbody>
          </table>
        </div>
      </details>`;
    parent.append(this.node);
    this.rays = [...this.node.querySelectorAll<HTMLElement>(".lab-rays span")];
    this.neurons = [...this.node.querySelectorAll<HTMLElement>(".lab-neurons span")];
    this.features = [...this.node.querySelectorAll<HTMLElement>(".lab-features b")];
    this.commands = [...this.node.querySelectorAll<HTMLElement>(".lab-controls td")];
    this.status = this.node.querySelector(".lab-state")!;
    this.metrics = [...this.node.querySelectorAll<HTMLElement>(".lab-metrics dd")];
    this.focus = this.node.querySelector("#lab-focus-label")!;
    this.toggle = this.node.querySelector("button")!;
    this.driverStats = this.node.querySelector("#lab-driver-stats")!;
    this.model = this.node.querySelector("#lab-model")!;
    this.incident = this.node.querySelector("#lab-incident")!;
    this.vehicle = [...this.node.querySelectorAll<HTMLElement>(".lab-vehicle dd")];
  }

  show(visible: boolean) {
    this.node.hidden = !visible;
  }

  update(trainer: FastTrainer, agent: AgentState, index: number, watchCoach: boolean) {
    const live = agent.telemetry;
    const session = trainer.observation;
    const driver = session?.drivers[index];
    this.status.textContent = trainer.observationDone ? "Qualified"
      : session && session.elapsed < 3 ? "First look · learners drive from fresh weights"
      : trainer.chasingBestTime ? "Timing different lines and braking points"
      : trainer.learningPhase === "swarm" && session ? "Practice · weights update as the cars drive"
      : phases[trainer.learningPhase];
    const metrics = [String(session?.cleanLaps ?? 0),
      (trainer.imitationSamples + (session?.drivers.reduce((total, car) => total + car.updates, 0) ?? 0)).toLocaleString(),
      String(trainer.qualificationAttempts + trainer.paceTrials), trainer.trainingError?.toFixed(3) ?? "—"];
    this.metrics.forEach((cell, i) => { if (cell.textContent !== metrics[i]) cell.textContent = metrics[i]; });
    const best = trainer.bestCrossingTime;
    const model = `Neural network ${live.input.length} → ${live.hidden.length} → 3 · ${trainer.paceTrials} timed trials` +
      (best === null ? "" : ` · best clean lap ${best.toFixed(2)} s`) +
      (trainer.trainingError === null ? "" : ` · coach error ${trainer.trainingError.toFixed(3)}`);
    if (this.model.textContent !== model) this.model.textContent = model;
    const coach = !agent.alive ? "Returning to the grid" : agent.coach ? "Coach drives"
      : live.coachBlend > 0 ? `Coach blend ${Math.round(live.coachBlend * 100)}%` : "Network drives";
    this.focus.textContent = `${agent.coach ? "Coach" : "Learner"} ${index + 1} · ${coach}`;
    const stats = driver ? `Try ${driver.attempts} · ${driver.crashes} wall hits · ${driver.updates} weight updates · ${driver.lessons} saved lessons` : "";
    if (this.driverStats.textContent !== stats) this.driverStats.textContent = stats;
    const crash = session?.crashes.at(-1);
    if (crash && session!.elapsed - crash.time < 4) {
      const kind = session!.drivers[crash.driver - 1].coach ? "Coach" : "Learner";
      const text = `${kind} ${crash.driver} hit the wall at ${Math.round(crash.progress * 100)}% of the lap`;
      if (this.incident.textContent !== text) this.incident.textContent = text;
    } else if (this.incident.textContent) this.incident.textContent = "";
    this.toggle.textContent = watchCoach ? "Watch a learner" : "Watch a coach";
    if (!this.node.querySelector("details")?.open) return;
    const clearance = live.input[Math.floor(DRIVE.rayCount / 2)];
    const vehicle = [`${Math.round(agent.speed * 3.6)} km/h`,
      `${(0.45 + clearance * (DRIVE.rayRange - 0.45)).toFixed(1)} m`, `${Math.round(live.coachBlend * 100)}%`];
    this.vehicle.forEach((node, i) => { if (node.textContent !== vehicle[i]) node.textContent = vehicle[i]; });
    this.rays.forEach((bar, i) => {
      const value = live.input[i];
      bar.style.setProperty("--clearance", `${Math.max(9, value * 100)}%`);
      bar.style.setProperty("--ray-color", value < 0.3 ? "#ff785c" : value < 0.55 ? "#eed18b" : "#6ce5d5");
      bar.title = `Sensor ${i + 1} · ${Math.round(value * 100)}% of range clear`;
    });
    this.features.forEach((element, i) => {
      element.textContent = live.input[DRIVE.rayCount + i].toFixed(2);
    });
    this.neurons.forEach((cell, i) => {
      const activation = live.hidden[i];
      cell.style.background = activation < 0 ? "#ff856c" : "#6ce5d5";
      cell.style.opacity = (0.1 + Math.abs(activation) * 0.9).toFixed(2);
    });
    [agent.lastThrottle, agent.lastSteer, agent.lastBrake].forEach((value, i) => {
      this.commands[i * 2].textContent = live.raw[i].toFixed(2);
      this.commands[i * 2 + 1].textContent = value.toFixed(2);
    });
  }
}
