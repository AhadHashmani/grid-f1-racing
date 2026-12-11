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

  constructor(parent: HTMLElement) {
    this.node = document.createElement("aside");
    this.node.className = "training-lab";
    this.node.hidden = true;
    this.node.innerHTML = `
      <details${matchMedia("(min-width: 701px)").matches ? " open" : ""}>
        <summary>Learning lab</summary>
        <div class="lab-content">
          <div class="lab-state"></div>
          <dl class="lab-metrics">
            <div><dt>Coach examples</dt><dd id="lab-examples">0</dd></div>
            <div><dt>Clean-lap tries</dt><dd id="lab-attempts">0</dd></div>
            <div><dt>Coach error</dt><dd id="lab-error" title="Running average difference between the coach’s actions and the network outputs. Lower means a closer match.">—</dd></div>
          </dl>
          <div class="lab-focus">
            <span id="lab-focus-label">Learner</span>
            <button type="button" class="wheel-btn" data-action="lab-focus">Watch a coach</button>
          </div>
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
  }

  show(visible: boolean) {
    this.node.hidden = !visible;
  }

  update(trainer: FastTrainer, agent: AgentState, index: number, watchCoach: boolean) {
    const live = agent.telemetry;
    this.status.textContent = trainer.champion ? "Saved model qualified on a clean lap" : phases[trainer.learningPhase];
    const metrics = [trainer.imitationSamples.toLocaleString(), String(trainer.qualificationAttempts),
      trainer.trainingError === null ? "—" : trainer.trainingError.toFixed(3)];
    this.metrics.forEach((cell, i) => { if (cell.textContent !== metrics[i]) cell.textContent = metrics[i]; });
    const coach = agent.coach ? "Coach drives" : live.coachBlend > 0 ?
      `Coach blend ${Math.round(live.coachBlend * 100)}%` : "Network leads";
    this.focus.textContent = `${agent.coach ? "Coach" : "Learner"} ${index + 1} · ${coach}`;
    this.toggle.textContent = watchCoach ? "Watch a learner" : "Watch a coach";
    if (!this.node.querySelector("details")?.open) return;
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
