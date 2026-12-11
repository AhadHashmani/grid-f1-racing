# GRID — F1 Neuro Racing

[Play GRID on GitHub Pages](https://ahadhashmani.github.io/grid-f1-racing/)

Shape a circuit, watch a swarm of neural cars train, then race the fastest validated model.

## Run locally

Use Node.js 24 LTS and npm.

```bash
npm ci
npm run dev
```

Open [http://127.0.0.1:3847](http://127.0.0.1:3847) in a browser with WebGL 2 support.

## Play

- **Build** lets you choose a circuit or drag its orange control points. The green marker shows the start and finish. Select **Train on this track** when you’re ready.
- **Train** shows the learning swarm and the progress of the driver being evaluated. The driver qualifies after a wall-free lap under evaluation physics.
- **Watch learned driver** replays the saved network under the same evaluation physics. The network controls throttle, steering, and braking for this mode.
- **Race champion** runs the exact saved model from its qualifying start. Both cars use the same physics, with side-by-side rolling starts and independent collision checks. Use WASD, the arrow keys, or the touch controls. Press C to switch between chase and hood views.

Open **Learning lab** in Train to see the focused car’s 21 wall sensors, five vehicle-state features, 24 hidden activations, and raw versus applied controls. Switch between a learner and its coach to see the difference. The learning runs in the browser. A neural network takes distance sensors and car state as input. Training combines imitation of scripted coaches with selection and mutation. The qualifying run freezes the network weights and removes coaching. The best validated weights and lap time are saved in this browser for each track layout. Qualifying, Watch, and Race share the fixed-step lap simulation.

## Verify

```bash
npm ci
npx playwright install chromium
npm test
npm run test:stress
npm run build
npm run test:production
```

On Linux CI, install Chromium and its system dependencies with `npx playwright install --with-deps chromium`. The default suite checks model qualification, collision handling, curated circuits, and browser interactions. The seeded stress probe replays the qualified network on several layouts and compares the replay time with the qualifying time. Production smoke tests open the built app at both `/` and `/grid-f1-racing/`, including the mobile editor and training layout.

## Deploy

Run `npm ci` and `npm run build`, then upload the contents of `dist/` to a static web host. Serve `index.html` at the chosen directory URL with a trailing slash. The build uses relative assets, so the same files work at a domain root or in a project directory. Use `npm run preview` to check the production files locally.

The **Verify and deploy GRID** workflow checks pull requests, uploads a `grid-static-site` artifact, and publishes passing builds from `main` to GitHub Pages. In the repository’s Pages settings, select **GitHub Actions** as the source. For optional Vercel deployment from `main`, configure a `VERCEL_TOKEN` repository secret and the `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` repository variables. On Vercel, select the Vite preset with `npm run build` as the build command and `dist` as the output directory.

Jolt is loaded on entry to Race to simulate impact fragments. The fixed-step driving model and qualifying checkpoints use the game’s own simulation.
