# GRID — F1 Neuro Racing

**[▶ Play GRID in your browser](https://ahadhashmani.github.io/grid-f1-racing/)**

Shape a circuit, watch a swarm of neural-network cars train, then race the fastest validated model. Everything runs in the browser: training, evaluation and the race all use the same fixed-step lap simulation.

## Highlights

- **Neural drivers.** Each car is driven by a small neural network. It takes 28 inputs (21 wall-sensor rays plus 7 readings about its motion and the approaching racing line), passes them through a hidden layer of 24 tanh units, and outputs throttle, steering and braking.
- **Learning from coaches and crashes.** An analytic coach generates driving examples, and learners copy them with one-step backpropagation. After wall impacts the cars save corrections, and crash memories carry over to cloned and bred drivers.
- **Neuroevolution.** A population of drivers (32 by default) trains in swarm, imitation and validation phases. Elites and their crash memories are kept, and new drivers are bred from elites with mutation.
- **Lap-time search.** After qualifying, timed trials compare policies on several racing lines and fine-tune braking and steering. A lap-time evolution strategy then searches for faster weights. Timed runs freeze the candidate's weights and give it no coaching, and only clean crossings count. The fastest clean lap becomes the champion.
- **Tracks.** Pick a curated circuit (Monza, Spa, Suzuka, Silverstone, Montreal, Singapore, Austin, Interlagos, Corkscrew Hills, Infinity Loop) or drag the control points to build your own.
- **Learning Lab.** Watch the focused car's wall sensors, inputs, hidden activations, and raw vs applied controls, and compare a learner with a coach.
- **Race the champion.** Drive against the saved model under the same physics, with a sector time split, pace for both cars and wall-impact counts.
- **Tested and deployed by CI.** Policy, collision, curated-circuit and browser tests run in GitHub Actions with Playwright, and passing builds on `main` publish to GitHub Pages.

## Stack

TypeScript · Three.js · Vite · Jolt Physics (WebAssembly, crash debris) · Effekseer (impact effect) · Playwright · GitHub Actions

## Run locally

Use Node.js 24 LTS and npm.

```bash
npm ci
npm run dev
```

Open [http://127.0.0.1:3847](http://127.0.0.1:3847) in a browser with WebGL 2 support.

## Play

- **Build** lets you choose a circuit or drag its orange control points. The green marker shows the start and finish. Select **Train on this track** when you’re ready.
- **Train** starts a fresh practice session. The cars explore, learn from wall impacts and coach examples, and retry with their updated weights. The live session lasts roughly one to two laps. **Playback 4×** is the default. It starts in real time and slows for the first crash, then speeds up the same simulation. Toggle it for 1× playback. The report ranks clean practice laps and lists every driver’s crashes and updates. Hold the report to pause Auto race, or select **Race champion** to start immediately.
- **Watch learned driver** replays the saved network under the same evaluation physics. The network controls throttle, steering, and braking for this mode.
- **Race champion** runs the exact saved model from its qualifying start. Both cars use the same physics, with side-by-side rolling starts and independent collision checks. Use WASD, the arrow keys, or the touch controls. Press C to switch between chase and hood views. The driver telemetry shows position, time split at the last shared sector, both cars’ pace, and distinct wall impacts.

Open **Learning Lab** to see the focused car’s 21 wall sensors, seven inputs about its motion and the approaching line, 24 hidden activations, and raw versus applied controls. Switch between a learner and a coach to compare who is steering. The visible swarm uses coach examples and saves corrections after wall impacts. After initial qualification, timed trials train and compare policies for several lines and fine-tune their braking and steering. The fastest clean crossing wins. Each timed run freezes the candidate network’s weights and gives it no coaching. A previously saved champion can enter that comparison and retain its place if it is faster. After a successful practice session the race checkpoint saves in this browser for that layout. Qualifying, Watch, and Race share the fixed-step lap simulation.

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

## Runtime and art

Race loads the WebAssembly port of [Jolt Physics](https://github.com/jrouwe/JoltPhysics.js) for rigid-body debris and [Effekseer for WebGL 1.80.8](https://github.com/effekseer/Effekseer/releases/tag/1808) for a brief hard-impact flare. The flare uses Effekseer’s CC0 ring sample from that release. The browser serves both runtimes and the effect from the built site. The original car, scenery, and material textures are generated by GRID’s Three.js code. The car itself uses GRID’s fixed-step solver for reproducible training and races.

Checkpoints earned under the previous driving physics stay in browser storage. Train once on a circuit in this build to qualify weights under the updated inputs and handling.
