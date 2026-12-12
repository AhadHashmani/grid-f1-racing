import * as THREE from "three";
import { DRIVE, driveHalf, wallFace } from "../sim/driveParams";
import { DEFAULT_CONTROL_POINTS, TRACK_SAMPLES, TRACK_WIDTH } from "./defaultTrack";
import {
  fitElevationToLength,
  gradeAt,
  heightAt,
  type ElevationProfile,
} from "./elevation";
import { DEFAULT_THEME, type TrackTheme } from "./trackThemes";

export type ControlPoint = { x: number; z: number };

export type TrackSample = {
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  normal: THREE.Vector3;
  distance: number;
};

export class Track {
  controlPoints: ControlPoint[];
  width: number;
  theme: TrackTheme = DEFAULT_THEME;
  private authoredElevation: ElevationProfile | null = null;
  elevation: ElevationProfile | null = null;
  samples: TrackSample[] = [];
  totalLength = 0;
  meshGroup = new THREE.Group();
  private roadMesh: THREE.Mesh | null = null;
  private markerGroup = new THREE.Group();

  constructor(controlPoints: ControlPoint[] = DEFAULT_CONTROL_POINTS, width = TRACK_WIDTH) {
    this.controlPoints = controlPoints.map((p) => ({ ...p }));
    this.width = width;
    this.meshGroup.name = "track";
    this.rebuild();
  }

  setControlPoints(points: ControlPoint[]) {
    this.controlPoints = points.map((p) => ({ ...p }));
    this.rebuild();
  }

  setTheme(theme: TrackTheme) {
    this.theme = theme;
    this.rebuild();
  }

  setElevation(profile: ElevationProfile | null) {
    this.authoredElevation = profile;
    this.rebuild();
  }

  rebuild() {
    while (this.meshGroup.children.length) {
      const child = this.meshGroup.children[0];
      this.meshGroup.remove(child);
      this.disposeObject(child);
    }
    this.roadMesh = null;
    this.markerGroup = new THREE.Group();

    this.buildSamples();
    this.elevation = fitElevationToLength(this.authoredElevation, this.totalLength);
    this.applyElevationToSamples();
    this.buildMeshes();
  }

  private applyElevationToSamples() {
    if (!this.elevation || this.samples.length === 0) return;
    const total = Math.max(this.totalLength, 1);
    for (const s of this.samples) {
      const p = s.distance / total;
      s.position.y = heightAt(p, this.elevation);
    }
  }

  heightAtProgress(progress: number): number {
    return heightAt(progress, this.elevation);
  }

  pitchAtProgress(progress: number): number {
    // True grade — must match asphalt so all four wheels sit on the road
    return Math.atan(gradeAt(progress, this.elevation, this.totalLength));
  }

  /** Height + pitch across a short wheelbase so the car sits flush on ramps. */
  rideAtProgress(progress: number, wheelbase = 2.45): { y: number; pitch: number } {
    const half = wheelbase * 0.5;
    const len = Math.max(this.totalLength, 1);
    const dP = half / len;
    const yR = this.heightAtProgress(progress - dP);
    const yF = this.heightAtProgress(progress + dP);
    return {
      y: (yR + yF) * 0.5,
      pitch: Math.atan2(yF - yR, wheelbase),
    };
  }

  /** Earth bank under elevated asphalt so hills look solid, not floating. */
  private buildEmbankment(half: number, theme: TrackTheme): THREE.Mesh {
    const n = this.samples.length;
    const positions: number[] = [];
    const indices: number[] = [];
    const bank = half + 2.8;
    for (let i = 0; i < n; i++) {
      const s = this.samples[i];
      const yTop = s.position.y - 0.02;
      const yBot = Math.min(-0.5, yTop - Math.max(1.2, yTop + 0.8));
      const lx = s.position.x + s.normal.x * bank;
      const lz = s.position.z + s.normal.z * bank;
      const rx = s.position.x - s.normal.x * bank;
      const rz = s.position.z - s.normal.z * bank;
      const clx = s.position.x + s.normal.x * (half + 0.1);
      const clz = s.position.z + s.normal.z * (half + 0.1);
      const crx = s.position.x - s.normal.x * (half + 0.1);
      const crz = s.position.z - s.normal.z * (half + 0.1);
      // outer L, outer R, inner R, inner L (top) then same at bottom — strip sides
      positions.push(lx, yBot, lz, rx, yBot, rz, crx, yTop, crz, clx, yTop, clz);
    }
    for (let i = 0; i < n; i++) {
      const a = i * 4;
      const b = ((i + 1) % n) * 4;
      // top deck of bank (grass shoulder)
      indices.push(a + 3, b + 3, a + 2, a + 2, b + 3, b + 2);
      // outer slope left
      indices.push(a, b, a + 3, a + 3, b, b + 3);
      // outer slope right
      indices.push(a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        color: theme.ground,
        roughness: 0.94,
        metalness: 0.02,
        side: THREE.DoubleSide,
      }),
    );
  }

  /** Dark underside of elevated ribbon. */
  private buildRoadUnderside(half: number): THREE.Mesh {
    const n = this.samples.length;
    const positions: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i < n; i++) {
      const s = this.samples[i];
      const y = s.position.y - 0.08;
      const l = s.position.clone().addScaledVector(s.normal, half);
      const r = s.position.clone().addScaledVector(s.normal, -half);
      positions.push(l.x, y, l.z, r.x, y, r.z);
    }
    for (let i = 0; i < n; i++) {
      const a = i * 2;
      const b = ((i + 1) % n) * 2;
      indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        color: 0x1a1c20,
        roughness: 0.9,
        metalness: 0.05,
        side: THREE.DoubleSide,
      }),
    );
  }

  private disposeObject(obj: THREE.Object3D) {
    obj.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      if (mesh.material) {
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) {
          if (material instanceof THREE.MeshStandardMaterial) {
            material.map?.dispose();
            material.bumpMap?.dispose();
          }
          material.dispose();
        }
      }
    });
  }

  private catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      0.5 *
      (2 * p1 +
        (-p0 + p2) * t +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
    );
  }

  private pointAt(i: number, t: number): THREE.Vector3 {
    const n = this.controlPoints.length;
    const p0 = this.controlPoints[(i - 1 + n) % n];
    const p1 = this.controlPoints[i % n];
    const p2 = this.controlPoints[(i + 1) % n];
    const p3 = this.controlPoints[(i + 2) % n];
    return new THREE.Vector3(
      this.catmullRom(p0.x, p1.x, p2.x, p3.x, t),
      0,
      this.catmullRom(p0.z, p1.z, p2.z, p3.z, t),
    );
  }

  private buildSamples() {
    const raw: THREE.Vector3[] = [];
    const n = this.controlPoints.length;
    const stepsPerSeg = Math.max(12, Math.floor(TRACK_SAMPLES / n));

    for (let i = 0; i < n; i++) {
      for (let s = 0; s < stepsPerSeg; s++) {
        raw.push(this.pointAt(i, s / stepsPerSeg));
      }
    }

    this.samples = [];
    this.totalLength = 0;
    let dist = 0;

    for (let i = 0; i < raw.length; i++) {
      const curr = raw[i];
      const next = raw[(i + 1) % raw.length];
      const prev = raw[(i - 1 + raw.length) % raw.length];
      const tangent = next.clone().sub(prev).normalize();
      const normal = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
      this.samples.push({
        position: curr.clone(),
        tangent,
        normal,
        distance: dist,
      });
      dist += curr.distanceTo(next);
    }
    this.totalLength = dist;
  }

  private buildMeshes() {
    const half = this.width * 0.5;
    const left: THREE.Vector3[] = [];
    const right: THREE.Vector3[] = [];

    for (const sample of this.samples) {
      left.push(sample.position.clone().addScaledVector(sample.normal, half));
      right.push(sample.position.clone().addScaledVector(sample.normal, -half));
    }

    // Road ribbon
    const roadGeo = new THREE.BufferGeometry();
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= this.samples.length; i++) {
      const index = i % this.samples.length;
      const l = left[index];
      const r = right[index];
      const y = this.samples[index].position.y + 0.02;
      positions.push(l.x, y, l.z, r.x, y, r.z);
      const u = i === this.samples.length ? 1 : this.samples[index].distance / Math.max(this.totalLength, 1);
      uvs.push(0, u * 20, 1, u * 20);
    }

    for (let i = 0; i < this.samples.length; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = (i + 1) * 2;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }

    roadGeo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    roadGeo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    roadGeo.setIndex(indices);
    roadGeo.computeVertexNormals();

    const theme = this.theme;
    const asphaltMap = this.makeAsphaltTexture(theme.road);
    asphaltMap.repeat.set(1, 1);
    const tarmacGrain = asphaltMap.clone();
    tarmacGrain.repeat.set(3, Math.max(12, this.totalLength / 9));
    tarmacGrain.colorSpace = THREE.NoColorSpace;
    const roadMat = new THREE.MeshStandardMaterial({
      map: asphaltMap,
      bumpMap: tarmacGrain,
      bumpScale: 0.007,
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.04,
    });
    this.roadMesh = new THREE.Mesh(roadGeo, roadMat);
    this.meshGroup.add(this.roadMesh);
    this.meshGroup.add(this.buildEmbankment(half, theme));
    this.meshGroup.add(this.buildRoadUnderside(half));

    const dummy = new THREE.Object3D();

    // Center dashed line — slightly above asphalt (no z-fight)
    const dashCount = Math.ceil(this.samples.length / 5);
    const dashes = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.16, 0.03, 1.8),
      new THREE.MeshStandardMaterial({
        color: 0xe8ecf2,
        roughness: 0.55,
        metalness: 0.05,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
      dashCount,
    );
    let di = 0;
    const tan3D = new THREE.Vector3();
    for (let i = 0; i < this.samples.length; i += 5) {
      const s = this.samples[i];
      const prev = this.samples[(i - 1 + this.samples.length) % this.samples.length];
      const next = this.samples[(i + 1) % this.samples.length];
      tan3D.copy(next.position).sub(prev.position).normalize();
      dummy.position.copy(s.position).setY(s.position.y + 0.045);
      dummy.lookAt(dummy.position.x + tan3D.x, dummy.position.y + tan3D.y, dummy.position.z + tan3D.z);
      dummy.updateMatrix();
      dashes.setMatrixAt(di++, dummy.matrix);
    }
    dashes.instanceMatrix.needsUpdate = true;
    this.meshGroup.add(dashes);

    // Solid kerb blocks inset from wall face (avoids flashing against barriers)
    const kerbStep = 1;
    const kerbPerSide = Math.ceil(this.samples.length / kerbStep);
    const kerbRed = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.55, 0.14, 1.05),
      new THREE.MeshStandardMaterial({ color: theme.kerbA, roughness: 0.55, metalness: 0.08 }),
      kerbPerSide * 2,
    );
    const kerbWhite = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.55, 0.14, 1.05),
      new THREE.MeshStandardMaterial({ color: theme.kerbB, roughness: 0.55, metalness: 0.08 }),
      kerbPerSide * 2,
    );
    let ri = 0;
    let wi = 0;
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < this.samples.length; i += kerbStep) {
        const s = this.samples[i];
        const prev = this.samples[(i - 1 + this.samples.length) % this.samples.length];
        const next = this.samples[(i + 1) % this.samples.length];
        tan3D.copy(next.position).sub(prev.position).normalize();
        const edge = s.position.clone().addScaledVector(s.normal, side * (half - 0.55));
        dummy.position.copy(edge).setY(s.position.y + 0.09);
        dummy.lookAt(dummy.position.x + tan3D.x, dummy.position.y + tan3D.y, dummy.position.z + tan3D.z);
        dummy.updateMatrix();
        if (Math.floor(i / kerbStep) % 2 === 0) kerbRed.setMatrixAt(ri++, dummy.matrix);
        else kerbWhite.setMatrixAt(wi++, dummy.matrix);
      }
    }
    kerbRed.count = ri;
    kerbWhite.count = wi;
    kerbRed.instanceMatrix.needsUpdate = true;
    kerbWhite.instanceMatrix.needsUpdate = true;
    this.meshGroup.add(kerbRed, kerbWhite);

    // Runoff gravel outside the walls
    this.meshGroup.add(this.buildRunoffRibbon(1, half));
    this.meshGroup.add(this.buildRunoffRibbon(-1, half));

    // Solid continuous barriers only (no overlapping neon face stripe = no flicker)
    this.meshGroup.add(this.buildWallBody(1, half));
    this.meshGroup.add(this.buildWallBody(-1, half));
    this.meshGroup.add(this.buildWallTopDeck(1, half));
    this.meshGroup.add(this.buildWallTopDeck(-1, half));

    // Abstract neon pylons outside the wall
    const postStep = 3;
    const postCount = Math.ceil(this.samples.length / postStep) * 2;
      const posts = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.22, 2.4, 0.22),
      new THREE.MeshStandardMaterial({
        color: theme.prop,
        roughness: 0.45,
        metalness: 0.35,
      }),
      postCount,
    );
    let postI = 0;
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < this.samples.length; i += postStep) {
        const s = this.samples[i];
        const pos = s.position.clone().addScaledVector(s.normal, side * (half + 0.85));
        if (this.project(pos).onTrack) continue;
        dummy.position.copy(pos).setY(s.position.y + 1.2);
        dummy.rotation.set(0, (i * 0.17) % Math.PI, 0);
        dummy.scale.set(1, 0.85 + ((i * 7) % 5) * 0.08, 1);
        dummy.updateMatrix();
        posts.setMatrixAt(postI++, dummy.matrix);
      }
    }
    posts.count = postI;
    posts.instanceMatrix.needsUpdate = true;
    this.meshGroup.add(posts);

    // The checker blocks mark the crossing line across the road.
    const start = this.samples[0];
    const startPrev = this.samples[this.samples.length - 1];
    const startNext = this.samples[1 % this.samples.length];
    const startTan3D = startNext.position.clone().sub(startPrev.position).normalize();
    const checkMatA = new THREE.MeshBasicMaterial({ color: 0x111111 });
    const checkMatB = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const checks = 8;
    for (let i = 0; i < checks; i++) {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(this.width / checks, 0.05, 1.0),
        i % 2 === 0 ? checkMatA : checkMatB,
      );
      const offset = (i - (checks - 1) / 2) * (this.width / checks);
      box.position
        .copy(start.position)
        .addScaledVector(start.normal, offset)
        .setY(start.position.y + 0.06);
      box.lookAt(box.position.x + startTan3D.x, box.position.y + startTan3D.y, box.position.z + startTan3D.z);
      this.meshGroup.add(box);
    }

    this.meshGroup.add(this.buildRaceMarkers());
    this.meshGroup.add(this.markerGroup);
  }

  private buildRaceMarkers(): THREE.Group {
    const markers = new THREE.Group();
    const stripe = new THREE.MeshBasicMaterial({ color: 0xf0f2f6 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x232730, roughness: 0.65 });
    const red = new THREE.MeshStandardMaterial({ color: this.theme.accent, roughness: 0.62 });
    const line = this.samples[0];
    const yaw = Math.atan2(line.tangent.x, line.tangent.z);
    const gantry = new THREE.Group();
    gantry.position.copy(line.position);
    gantry.rotation.y = yaw;

    const span = this.width + 4.7;
    for (const side of [-1, 1]) {
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.42, 5.8, 0.55), steel);
      pole.position.set(side * span / 2, 2.9, 0.7);
      gantry.add(pole);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span + 0.7, 0.82, 0.68), steel);
    beam.position.set(0, 5.65, 0.7);
    gantry.add(beam);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(span + 0.4, 0.12, 0.74), red);
    trim.position.set(0, 5.2, 0.7);
    gantry.add(trim);
    markers.add(gantry);

    // Paint two grid outlines beside the common start line.
    for (const laneX of [0, 2.4]) {
      const grid = new THREE.Group();
      grid.position.copy(line.position).addScaledVector(line.tangent, -2);
      grid.position.y = this.heightAtProgress(1 - 2 / this.totalLength) + 0.07;
      grid.rotation.y = yaw;
      for (const side of [-1, 1]) {
        const edge = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.018, 3), stripe);
        edge.position.set(laneX + side * 1.02, 0, 0);
        grid.add(edge);
      }
      const back = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.018, 0.1), stripe);
      back.position.set(laneX, 0, -1.5);
      grid.add(back);
      markers.add(grid);
    }

    // Paired high-contrast markers flag the approach to the sharpest bends.
    let lastMarked = 0;
    for (const sample of this.samples) {
      const distance = sample.distance;
      if (distance < lastMarked + 53 || distance > this.totalLength - 30) continue;
      const turn = this.sampleAtProgress((distance + 19) / this.totalLength);
      if (sample.tangent.dot(turn.tangent) > 0.78) continue;
      for (const side of [-1, 1]) {
        const p = sample.position.clone().addScaledVector(sample.normal, side * (this.width / 2 + 1.8));
        const board = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.7, 0.2), stripe);
        board.position.copy(p).add(new THREE.Vector3(0, 1.7, 0));
        board.rotation.y = Math.atan2(sample.tangent.x, sample.tangent.z);
        markers.add(board);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.45, 0.18), steel);
        post.position.copy(p).add(new THREE.Vector3(0, 0.72, 0));
        markers.add(post);
        const slash = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.64, 0.25), red);
        slash.position.copy(board.position);
        slash.rotation.copy(board.rotation);
        markers.add(slash);
      }
      lastMarked = distance;
    }
    return markers;
  }

  getStartPose(): { position: THREE.Vector3; yaw: number } {
    const s = this.samples[0];
    return {
      position: s.position.clone().setY(0.35),
      yaw: Math.atan2(s.tangent.x, s.tangent.z),
    };
  }

  getSpawnPose(lane = 0): { position: THREE.Vector3; yaw: number } {
    const s = this.samples[Math.min(4, this.samples.length - 1)];
    // Keep cars well inside the asphalt even on tight edited corners
    const maxLateral = this.width * 0.28;
    const lateral = THREE.MathUtils.clamp(lane * 1.6, -maxLateral, maxLateral);
    return {
      position: s.position.clone().addScaledVector(s.normal, lateral).setY(0.35),
      yaw: Math.atan2(s.tangent.x, s.tangent.z),
    };
  }

  /** Stable fingerprint so we can invalidate brains after the layout changes. */
  hashLayout(): string {
    const parts = this.controlPoints.map((p) => `${p.x},${p.z}`);
    return `${parts.join("|")}|w${this.width}`;
  }

  /** Soft runoff band outside the wall. */
  private buildRunoffRibbon(side: number, half: number): THREE.Mesh {
    const n = this.samples.length;
    const inner = half + 0.05;
    const outer = half + 3.2;
    const positions: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i < n; i++) {
      const s = this.samples[i];
      const y = s.position.y + 0.01;
      const ix = s.position.x + s.normal.x * side * inner;
      const iz = s.position.z + s.normal.z * side * inner;
      const ox = s.position.x + s.normal.x * side * outer;
      const oz = s.position.z + s.normal.z * side * outer;
      positions.push(ix, y, iz, ox, y, oz);
    }
    for (let i = 0; i < n; i++) {
      const a = i * 2;
      const b = ((i + 1) % n) * 2;
      if (side > 0) indices.push(a, b, a + 1, a + 1, b, b + 1);
      else indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return new THREE.Mesh(
      geo,
      new THREE.MeshLambertMaterial({
        color: this.theme.runoff,
        side: THREE.DoubleSide,
      }),
    );
  }

  /** Procedural asphalt map — grit + subtle wear so the ribbon reads as real tarmac. */
  private makeAsphaltTexture(baseColor: number): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    const r = (baseColor >> 16) & 255;
    const g = (baseColor >> 8) & 255;
    const b = baseColor & 255;
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 4200; i++) {
      const n = (Math.random() * 28) | 0;
      const shade = (Math.random() > 0.5 ? 1 : -1) * n;
      ctx.fillStyle = `rgba(${Math.max(0, Math.min(255, r + shade))},${Math.max(0, Math.min(255, g + shade))},${Math.max(0, Math.min(255, b + shade))},0.55)`;
      ctx.fillRect((Math.random() * size) | 0, (Math.random() * size) | 0, 1 + ((Math.random() * 2) | 0), 1);
    }
    // Soft longitudinal wear streaks + rubber marks
    for (let x = 34; x < size; x += 42) {
      ctx.fillStyle = "rgba(255,255,255,0.013)";
      ctx.fillRect(x, 0, 2, size);
      ctx.fillStyle = "rgba(0,0,0,0.026)";
      ctx.fillRect(x + 8, 0, 1, size);
    }
    for (let i = 0; i < 24; i++) {
      ctx.strokeStyle = `rgba(20,20,24,${0.025 + Math.random() * 0.05})`;
      ctx.lineWidth = 1 + Math.random() * 2;
      const x = Math.random() * size;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + (Math.random() - 0.5) * 8, size);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /** Solid vertical wall slab flush with the asphalt edge (matches wallFace). */
  private buildWallBody(side: number, half: number): THREE.Mesh {
    const n = this.samples.length;
    // Inset outer edge only — single solid slab, no coplanar neon face
    const inner = half + 0.02;
    const outer = half + DRIVE.wallDepth;
    const positions: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i < n; i++) {
      const s = this.samples[i];
      const y0 = s.position.y + 0.02;
      const y1 = s.position.y + 1.35;
      const ix = s.position.x + s.normal.x * side * inner;
      const iz = s.position.z + s.normal.z * side * inner;
      const ox = s.position.x + s.normal.x * side * outer;
      const oz = s.position.z + s.normal.z * side * outer;
      positions.push(ix, y0, iz, ix, y1, iz, ox, y0, oz, ox, y1, oz);
    }
    for (let i = 0; i < n; i++) {
      const a = i * 4;
      const b = ((i + 1) % n) * 4;
      if (side > 0) {
        indices.push(a, b, a + 1, a + 1, b, b + 1);
        indices.push(a + 2, a + 3, b + 2, a + 3, b + 3, b + 2);
      } else {
        indices.push(a, a + 1, b, a + 1, b + 1, b);
        indices.push(a + 2, b + 2, a + 3, a + 3, b + 2, b + 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      color: this.theme.wall,
      roughness: 0.62,
      metalness: 0.18,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    return new THREE.Mesh(geo, mat);
  }

  /** Wide horizontal top of the barrier — solid, non-emissive. */
  private buildWallTopDeck(side: number, half: number): THREE.Mesh {
    const n = this.samples.length;
    const inner = half + 0.02;
    const outer = half + DRIVE.wallDepth + 0.02;
    const positions: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i < n; i++) {
      const s = this.samples[i];
      const y = s.position.y + 1.36;
      const ix = s.position.x + s.normal.x * side * inner;
      const iz = s.position.z + s.normal.z * side * inner;
      const ox = s.position.x + s.normal.x * side * outer;
      const oz = s.position.z + s.normal.z * side * outer;
      positions.push(ix, y, iz, ox, y, oz);
    }
    for (let i = 0; i < n; i++) {
      const a = i * 2;
      const b = ((i + 1) % n) * 2;
      if (side > 0) indices.push(a, b, a + 1, a + 1, b, b + 1);
      else indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        color: this.theme.wallTop,
        roughness: 0.48,
        metalness: 0.22,
        side: THREE.DoubleSide,
      }),
    );
  }

  /**
   * Returns signed progress 0..1 and nearest sample index.
   * preferProgress keeps folded / custom maps from snapping to a parallel ribbon.
   */
  project(
    position: THREE.Vector3,
    preferProgress?: number,
  ): { progress: number; index: number; lateral: number; onTrack: boolean } {
    let best = 0;
    let bestScore = Infinity;
    const total = Math.max(this.totalLength, 1);
    const n = this.samples.length;
    const consider: number[] = [];
    if (preferProgress != null && n > 8) {
      const targetDist = (((preferProgress % 1) + 1) % 1) * total;
      let lo = 0;
      let hi = n - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (this.samples[mid].distance < targetDist) lo = mid + 1;
        else hi = mid;
      }
      const center = lo;
      const radius = Math.max(16, Math.floor(n * 0.12));
      for (let k = -radius; k <= radius; k++) {
        consider.push((center + k + n * 4) % n);
      }
    } else {
      for (let i = 0; i < n; i++) consider.push(i);
    }
    for (const i of consider) {
      const sample = this.samples[i];
      const dx = position.x - sample.position.x;
      const dz = position.z - sample.position.z;
      let d = dx * dx + dz * dz;
      if (preferProgress != null) {
        const p = sample.distance / total;
        let dp = Math.abs(p - preferProgress);
        if (dp > 0.5) dp = 1 - dp;
        d += dp * dp * 400;
      }
      if (d < bestScore) {
        bestScore = d;
        best = i;
      }
    }
    const sample = this.samples[best];
    const lateral =
      (position.x - sample.position.x) * sample.normal.x +
      (position.z - sample.position.z) * sample.normal.z;
    const onTrack = Math.abs(lateral) <= driveHalf(this.width);
    const progress = sample.distance / total;
    return { progress, index: best, lateral, onTrack };
  }

  /**
   * Clamp a world position onto the inner wall face.
   * Mutates `position` XZ; returns true if it hit (caller should crash).
   */
  resolveWall(position: THREE.Vector3, preferProgress?: number): boolean {
    const proj = this.project(position, preferProgress);
    const limit = driveHalf(this.width);
    if (Math.abs(proj.lateral) <= limit) return false;
    const sample = this.samples[proj.index];
    const lat = Math.sign(proj.lateral) * limit;
    position.x = sample.position.x + sample.normal.x * lat;
    position.z = sample.position.z + sample.normal.z * lat;
    return true;
  }

  /** S/F wrap — preferProgress can stick near 1.0 on folded finishes. */
  crossedFinish(prevProgress: number, nextProgress: number): boolean {
    if (prevProgress > 0.78 && nextProgress < 0.22) return true;
    return nextProgress - prevProgress < -0.55;
  }

  /**
   * Raycast in XZ plane from origin along direction.
   * Hits the asphalt/wall face so bots “see” barriers early and clearly.
   */
  raycast(origin: THREE.Vector3, direction: THREE.Vector3, maxDist = DRIVE.rayRange): number {
    const dir = direction.clone().setY(0).normalize();
    const step = DRIVE.rayStep;
    const start = 0.45;
    const face = wallFace(this.width);
    for (let d = start; d <= maxDist; d += step) {
      const p = origin.clone().addScaledVector(dir, d);
      const { lateral } = this.project(p);
      if (Math.abs(lateral) >= face) {
        return Math.max(0, (d - start) / (maxDist - start));
      }
    }
    return 1;
  }

  /** Auto-place checkpoints evenly around the track (denser on longer circuits). */
  getCheckpointProgresses(count?: number): number[] {
    const n = count ?? Math.max(20, Math.round(this.totalLength / 12));
    const result: number[] = [];
    for (let i = 1; i <= n; i++) {
      result.push(i / (n + 1));
    }
    return result;
  }

  sampleAtProgress(progress: number): TrackSample {
    const target = ((progress % 1) + 1) % 1;
    let best = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < this.samples.length; i++) {
      const p = this.samples[i].distance / Math.max(this.totalLength, 1);
      const diff = Math.abs(p - target);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = i;
      }
    }
    return this.samples[best];
  }
}
