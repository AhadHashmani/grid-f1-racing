import "./style.css";

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("Missing #app root");
const intro = app.querySelector(".boot");

try {
  const { Game } = await import("./game/Game");
  await new Game(app).ready;
  intro?.remove();
  app.querySelector<HTMLButtonElement>("#home-panel button")?.focus();
} catch (err) {
  console.error(err);
  app.innerHTML = `
    <div class="boot boot-error" role="alert">
      <strong class="boot-wordmark">GRID</strong>
      <small>The circuit could not start. Reload the page or check that WebGL is enabled.</small>
      <button type="button">Reload GRID</button>
    </div>`;
  app.querySelector("button")?.addEventListener("click", () => window.location.reload());
}
