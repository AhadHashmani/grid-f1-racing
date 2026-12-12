import type { FastTrainer } from "../sim/FastTrainer";

export function trainingReport(trainer: FastTrainer) {
  const session = trainer.observation!;
  const report = document.createElement("section");
  report.className = "training-report";

  const drivers = [...session.drivers].sort((a, b) =>
    (a.bestTime ?? Infinity) - (b.bestTime ?? Infinity) || b.progress - a.progress || a.crashes - b.crashes);
  const fastest = drivers[0];
  const overview = document.createElement("dl");
  overview.className = "report-totals";
  const facts = [
    ["Time on track", `${Math.round(session.elapsed)} s`],
    ["Swarm crashes", session.crashCount.toLocaleString()],
    ["Quickest live lap", fastest.bestTime === null ? "None completed" : `${fastest.bestTime.toFixed(2)} s`],
  ];
  for (const [label, value] of facts) {
    const field = document.createElement("div");
    const name = document.createElement("dt");
    name.textContent = label;
    const number = document.createElement("dd");
    number.textContent = value;
    field.append(name, number);
    overview.append(field);
  }

  const source = document.createElement("p");
  const best = trainer.bestCrossingTime!;
  const comparison = trainer.paceBaseline !== null && trainer.paceBaseline - best >= 0.01
    ? ` (down from ${trainer.paceBaseline.toFixed(2)} s)` : "";
  source.textContent = `Champion ${best.toFixed(2)} s${comparison}. ${trainer.paceCleanTrials} clean of ${trainer.paceTrials} timed trials.`;

  const grid = document.createElement("div");
  grid.className = "report-grid";
  grid.tabIndex = 0;
  grid.setAttribute("role", "region");
  grid.setAttribute("aria-label", "Driver standings");
  grid.innerHTML = `
    <table>
      <caption class="sr-only">Live swarm results, quickest clean laps first</caption>
      <thead><tr>
        <th scope="col">Driver</th><th scope="col">Best lap</th><th scope="col">Crashes</th>
        <th scope="col">Updates</th><th scope="col">Laps</th>
      </tr></thead>
      <tbody></tbody>
    </table>`;
  const rows = grid.querySelector("tbody")!;
  for (const driver of drivers) {
    const row = rows.insertRow();
    const name = document.createElement("th");
    name.scope = "row";
    name.textContent = `${driver.coach ? "Coach" : "Learner"} ${driver.id}`;
    row.append(name);
    const time = driver.bestTime === null ? `${Math.floor(driver.progress * 100)}%` : `${driver.bestTime.toFixed(2)} s`;
    for (const text of [time, String(driver.crashes), driver.updates.toLocaleString(), String(driver.cleanLaps)]) {
      row.insertCell().textContent = text;
    }
  }
  const note = document.createElement("p");
  note.className = "report-note";
  note.textContent = `${drivers.length} drivers. Live laps can include coaching. Percentages show incomplete laps. Updates are learning steps from coach examples.`;
  const countdown = document.createElement("p");
  countdown.className = "report-countdown";
  countdown.id = "report-countdown";
  report.append(source, overview, grid, note, countdown);
  return report;
}
