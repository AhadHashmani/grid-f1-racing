import * as THREE from "three";
import { FastTrack } from "../sim/FastTrack";
import type { Track } from "./Track";
import type { TrackTheme } from "./trackThemes";

type Placement = {
  x: number;
  z: number;
  scale: number;
  angle: number;
};

const groundLevel = -0.06;

/** Reserve the entire prop footprint, including overhanging foliage and roofs. */
export function clearOfCircuit(track: FastTrack, x: number, z: number, radius: number) {
  const clearance = track.width * 0.5 + 4.5 + radius;
  return track.samples.every((sample, i) => {
    const next = track.samples[(i + 1) % track.samples.length];
    const dx = next.x - sample.x;
    const dz = next.z - sample.z;
    const t = Math.max(0, Math.min(1, ((x - sample.x) * dx + (z - sample.z) * dz) / (dx * dx + dz * dz || 1)));
    return (x - sample.x - dx * t) ** 2 + (z - sample.z - dz * t) ** 2 > clearance ** 2;
  });
}

export function buildCircuitScenery(track: Track, theme: TrackTheme) {
  const scenery = new THREE.Group();
  const layout = new FastTrack(track.controlPoints, track.width);
  const trees: Placement[] = [];
  const stands: Placement[] = [];
  const lights: Placement[] = [];

  for (let i = 0; i < 94; i++) {
    const angle = i * 2.3999632;
    const ring = 35 + 11 * ((i * 17) % 12);
    const x = Math.cos(angle) * ring;
    const z = Math.sin(angle) * ring;
    const scale = 0.72 + ((i * 11) % 17) / 24;
    if (clearOfCircuit(layout, x, z, 3.2 * scale)) trees.push({ x, z, scale, angle });
  }

  for (let i = 0; i < 10; i++) {
    const angle = i * Math.PI / 5;
    for (let radius = 73; radius <= 151; radius += 13) {
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (!clearOfCircuit(layout, x, z, 15)) continue;
      stands.push({ x, z, angle: angle + Math.PI / 2, scale: 1 });
      break;
    }
  }

  for (let i = 0; i < 20; i++) {
    const road = layout.sampleAtProgress(i / 20);
    const side = i % 2 === 0 ? 1 : -1;
    const offset = layout.width * 0.5 + 11;
    const x = road.x + road.nx * offset * side;
    const z = road.z + road.nz * offset * side;
    if (clearOfCircuit(layout, x, z, 1.8)) lights.push({ x, z, angle: Math.atan2(road.tx, road.tz), scale: 1 });
  }

  const dummy = new THREE.Object3D();
  function add(name: string, items: Placement[], geometry: THREE.BufferGeometry, color: number, y: number, radius: number,
    setColor?: (index: number) => number) {
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.82 });
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    mesh.name = name;
    mesh.userData.placements = items;
    mesh.userData.footprint = radius;
    items.forEach((item, i) => {
      dummy.position.set(item.x, groundLevel + y * item.scale, item.z);
      dummy.rotation.y = item.angle;
      dummy.scale.setScalar(item.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (setColor) mesh.setColorAt(i, new THREE.Color(setColor(i)));
    });
    mesh.computeBoundingSphere();
    scenery.add(mesh);
  }

  add("Tree trunks", trees, new THREE.CylinderGeometry(0.2, 0.32, 3.4, 6), 0x554032, 1.7, 0.32);
  add("Tree canopy", trees, new THREE.IcosahedronGeometry(2.6, 1), 0xffffff, 4.0, 2.6,
    (i) => [0x31533a, 0x476b44, 0x537048, 0x234831][i % 4]);
  add("Grandstand concrete", stands, new THREE.BoxGeometry(26, 4.5, 6.5), theme.prop, 2.25, 14);
  add("Grandstand seats", stands, new THREE.BoxGeometry(25, 1.8, 6), theme.accent, 5, 13);
  const roofPosts = stands.flatMap((stand) => {
    const cosine = Math.cos(stand.angle);
    const sine = Math.sin(stand.angle);
    return [-10.4, 10.4].map((x) => ({
      ...stand,
      x: stand.x + cosine * x + sine * 2.45,
      z: stand.z - sine * x + cosine * 2.45,
    }));
  });
  add("Grandstand roof posts", roofPosts, new THREE.BoxGeometry(0.28, 2.3, 0.28), 0x333e48, 6.65, 0.2);
  add("Grandstand roof", stands, new THREE.BoxGeometry(28, 0.32, 7.5), 0x212b35, 7.8, 14.5);
  add("Floodlight poles", lights, new THREE.CylinderGeometry(0.09, 0.16, 7, 7), 0x788794, 3.5, 0.16);
  add("Floodlight heads", lights, new THREE.BoxGeometry(1.8, 0.38, 0.32), 0xe9e5cf, 7, 0.93);
  return scenery;
}
