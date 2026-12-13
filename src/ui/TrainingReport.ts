import { RACING_LINE_NAMES } from "../sim/RacingLine";
import type { FastTrainer } from "../sim/FastTrainer";
import { FAST_INPUTS } from "../sim/FastTrainer";
import { BRAIN_HIDDEN } from "../sim/driveParams";

function weightCount(trainer: FastTrainer) {
  const brain = trainer.champion;
  return brain ? brain.w1.length + brain.b1.length + brain.w2.length + brain.b2.length
    : FAST_INPUTS * BRAIN_HIDDEN + BRAIN_HIDDEN + BRAIN_HIDDEN * 3 + 3;
}

/** Best clean lap so far after each timed trial, so the report can show the model improving. */
function bestSoFar(trainer: FastTrainer) {
  let best = Infinity;
  return trainer.paceResults.map((run) => {
    if (run.time !== null && run.time < best) best = run.time;
    return Number.isFinite(best) ? best : null;
  });
}

function curveSvg(values: (number | null)[]) {
  const points = values.map((value, i) => [i, value] as const).filter((p): p is readonly [number, number] => p[1] !== null);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 320 120");
  svg.setAttribute("class", "learning-curve");
  svg.setAttribute("role", "img");
  if (points.length < 2) {
    svg.setAttribute("aria-label", "Not enough clean timed trials to draw a learning curve");
    return svg;
  }
  const lo = Math.min(...points.map((p) => p[1]));
  const hi = Math.max(...points.map((p) => p[1]));
  const x = (i: number) => 8 + (i / Math.max(1, values.length - 1)) * 250;
  const y = (v: number) => 14 + (hi === lo ? 1 : (hi - v) / (hi - lo)) * 92;
  const line = document.createElementNS(svg.namespaceURI, "polyline");
  line.setAttribute("points", points.map(([i, v]) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" "));
  line.setAttribute("fill", "none");
  line.setAttribute("stroke", "currentColor");
  line.setAttribute("stroke-width", "2");
  svg.append(line);
  for (const [text, yPos] of [[`${hi.toFixed(2)} s`, 11], [`${lo.toFixed(2)} s`, 118]] as const) {
    const label = document.createElementNS(svg.namespaceURI, "text");
    label.setAttribute("x", "312");
    label.setAttribute("y", String(yPos));
    label.setAttribute("text-anchor", "end");
    label.setAttribute("font-size", "9");
    label.setAttribute("fill", "currentColor");
    label.setAttribute("opacity", "0.7");
    label.textContent = text;
    svg.append(label);
  }
  svg.setAttribute("aria-label",
    `Best clean lap fell from ${hi.toFixed(2)} s to ${lo.toFixed(2)} s over ${values.length} timed trials`);
  return svg;
}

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
    ["Network", `${FAST_INPUTS} → ${BRAIN_HIDDEN} → 3`],
    ["Trained weights", String(weightCount(trainer)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")],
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
    <option value="model">The model</option><option value="curve">Learning curve</option>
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
    if (selected === "curve") {
      const series = bestSoFar(trainer);
      const first = series.find((v) => v !== null) ?? null;
      const last = series.at(-1) ?? null;
      const gain = first !== null && last !== null ? first - last : 0;
      const summary = document.createElement("p");
      summary.className = "report-note";
      summary.textContent = first === null
        ? "No clean timed trial yet."
        : `Each timed trial is a candidate network driving a full lap. The curve is the best clean lap so far: ` +
          `${first.toFixed(2)} s on the first clean trial, ${last!.toFixed(2)} s after ${series.length} trials ` +
          `(${gain.toFixed(2)} s gained). Only candidates that lap faster without touching a wall replace the champion.`;
      detail.replaceChildren(curveSvg(series), summary);
    } else if (selected === "model") {
      const champion = trainer.champion;
      const improving = trainer.paceResults.filter((run) => run.personalBest).length;
      table(["Stage", "How the network learns", "Measured here"], [
        ["1 · Imitation", "An analytic coach drives; the network is trained by backpropagation (gradient steps on tanh layers) to copy its throttle, steering and braking from the sensor readings.",
          `${trainer.imitationSamples.toLocaleString()} labelled examples`],
        ["2 · Neuroevolution", "A swarm of networks drives from fresh weights. Wall hits are stored as crash lessons, and each retry updates the weights toward the corrective action.",
          `${session.crashCount.toLocaleString()} crashes learned from`],
        ["3 · Lap-time search", "Candidate networks are timed on full laps over different racing lines, braking points and steering gains. Improvements are kept, mutations that hit a wall are discarded.",
          `${trainer.paceTrials} trials, ${improving} new records`],
        ["4 · Frozen replay", "The champion's weights are frozen. The rival and Watch replay them with no coach input, so what you race is the learned policy.",
          champion ? `${champion.racingLine ? RACING_LINE_NAMES[champion.racingLine] : "Centre"} line` : "Not qualified"],
        ["Architecture", `${FAST_INPUTS} inputs (21 wall sensors plus speed, lateral offset, alignment, turn ahead, side bias, line bearing, corner speed), one tanh hidden layer of ${BRAIN_HIDDEN} neurons, 3 outputs (throttle, steering, brake).`,
          `${weightCount(trainer).toLocaleString()} weights`],
        ["Coach error", "Average gap between the network's commands and the coach's during imitation. Lower means the network has absorbed the coach's behaviour.",
          trainer.trainingError === null ? "—" : trainer.trainingError.toFixed(3)],
      ], "How the model learns and what it measured");
    } else if (selected === "drivers") {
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
