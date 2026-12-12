import { RACING_LINE_NAMES } from "../sim/RacingLine";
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
  const best = trainer.bestCrossingTime;
  const comparison = best !== null && trainer.paceBaseline !== null && trainer.paceBaseline - best >= 0.01
    ? ` (down from ${trainer.paceBaseline.toFixed(2)} s)` : "";
  source.textContent = best === null ? "The three-lap practice limit ended before a driver qualified."
    : `Champion ${best.toFixed(2)} s${comparison}. ${trainer.paceCleanTrials} clean of ${trainer.paceTrials} timed trials.`;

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
  const view = document.createElement("div");
  view.className = "report-view";
  view.innerHTML = `<label>Report view <select aria-label="Report view">
    <option value="standings">Standings</option><option value="drivers">Driver detail</option>
    <option value="trials">Timed trials</option><option value="session">Session totals</option>
  </select></label>`;
  const detail = document.createElement("div");
  detail.className = "report-grid";
  detail.tabIndex = 0;
  detail.setAttribute("role", "region");
  detail.setAttribute("aria-label", "Report details");
  detail.hidden = true;

  function table(headers: string[], records: (string | number)[][], name: string) {
    const table = document.createElement("table");
    table.setAttribute("aria-label", name);
    const header = table.createTHead().insertRow();
    headers.forEach((label) => {
      const field = document.createElement("th");
      field.scope = "col";
      field.textContent = label;
      header.append(field);
    });
    const body = table.createTBody();
    records.forEach((record) => {
      const row = body.insertRow();
      record.forEach((value) => { row.insertCell().textContent = String(value); });
    });
    detail.replaceChildren(table);
  }
  const time = (seconds: number | null) => seconds === null ? "—" : `${seconds.toFixed(2)} s`;
  view.querySelector("select")!.addEventListener("change", (event) => {
    const selected = (event.target as HTMLSelectElement).value;
    grid.hidden = selected !== "standings";
    detail.hidden = !grid.hidden;
    note.hidden = grid.hidden;
    detail.scrollTop = 0;
    if (selected === "drivers") {
      table(["Driver", "Tries", "Avg lap", "Top km/h", "Lessons"], drivers.map((driver) => [
        `${driver.coach ? "Coach" : "Learner"} ${driver.id}`, driver.attempts,
        time(driver.cleanLaps ? driver.lapTimeTotal / driver.cleanLaps : null),
        Math.round(driver.topSpeed * 3.6), driver.lessons,
      ]), "Per-driver attempts, speed and lessons");
    } else if (selected === "trials") {
      table(["Trial", "Line", "Lap", "S1", "S2", "S3"], trainer.paceResults.map((run, i) => [
        `${i + 1}${run.personalBest ? " ↑" : ""}`, RACING_LINE_NAMES[run.line], time(run.time),
        ...[0, 1, 2].map((sector) => time(run.sectors[sector] ?? null)),
      ]), "Clean lap and sector times for each timed trial");
    } else if (selected === "session") {
      const covered = drivers.filter((driver) => driver.cleanLaps > 0).length;
      table(["Measure", "Result"], [
        ["Drivers with a lap", `${covered} / ${drivers.length}`],
        ["Clean practice laps", session.cleanLaps],
        ["Clean timed trials", `${trainer.paceCleanTrials} / ${trainer.paceTrials}`],
        ["Coach examples used by candidates", trainer.imitationSamples.toLocaleString()],
        ["Learning steps in the swarm", drivers.reduce((sum, driver) => sum + driver.updates, 0).toLocaleString()],
        ["Saved crash lessons across drivers", drivers.reduce((sum, driver) => sum + driver.lessons, 0)],
        ...session.sectorCrashes.map((count, index) => [`Wall hits in sector ${index + 1}`, count]),
      ], "Session totals");
    }
  });
  report.append(source, overview, view, grid, detail, note, countdown);
  return report;
}
