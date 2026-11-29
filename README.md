# GRID — F1 Neuro Racing

Build a circuit, watch a full swarm of neural cars learn it, then race the champion.

## How to play

1. **Build** — drag orange balls (or hit **Random Layout**) to shape the track  
2. **Train** — watch every simulation car learn together from a wide overview  
3. **Race** — unlocks after a bot finishes a lap; you (red) vs a faster polished champion (teal)

Random Layout cycles eight distinct F1-inspired circuits (Monza, Spa, Suzuka, Silverstone, Montreal, Singapore, Austin, Interlagos) — straights, hairpins, and chicanes, not ovals. Each is pre-tested so the swarm can learn it; the champion gets hot-lap polish and a pace edge.

## Run locally

```bash
npm install
npm run dev
```

Open the URL Vite prints (default `http://127.0.0.1:3847`).

## Controls

| Action | Input |
| --- | --- |
| Drive | `W A S D` / arrows, or on-screen pad |
| Jump to champion while training | `Space` (only after a lap) |
| Build track | **1 · Build** → drag orange balls (teal = start/finish) |

## Collision & performance

Walls use continuous collision (substeps + swept samples + binary time-of-impact refine) so cars cannot phase through barriers at high speed. Training adapts sim steps to frame time, uses lightweight swarm meshes, and skips redundant wall re-projection when drawing.

## Verify

```bash
npm run test:walls    # swarm never past driveHalf
npm run test:tunnel   # high-speed rams stay clamped
npm run test:stress   # train+race on default/random layouts
npm run test:e2e      # Playwright: random maps + UI smoke
```

## Stack

Vite · TypeScript · Three.js · Playwright
