import "./style.css";

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) {
  throw new Error("Missing #app root");
}

// Instant first paint while Three.js chunk evaluates
app.innerHTML = `<div class="boot" role="status"><strong>GRID</strong><small>Loading circuit…</small></div>`;

try {
  const { Game } = await import("./game/Game");
  app.replaceChildren(); // clear boot only after module loads
  new Game(app);
} catch (err) {
  console.error(err);
  app.innerHTML = `
    <div class="boot" role="alert">
      <strong>GRID</strong>
      <small>The circuit could not start. Reload the page or check that WebGL is enabled.</small>
      <button type="button">Reload GRID</button>
    </div>`;
  app.querySelector("button")?.addEventListener("click", () => window.location.reload());
}
