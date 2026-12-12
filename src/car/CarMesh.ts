import * as THREE from "three";

import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** Bake the swarm car into one draw, with contrasting tires and aero. */
export function createSimpleCarMesh(color = 0xe10600): THREE.Group {
  const parts: THREE.BufferGeometry[] = [];
  const paint = (geometry: THREE.BufferGeometry, tint: number) => {
    const rgb = new THREE.Color(tint);
    const colors = new Float32Array(geometry.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i);
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    parts.push(geometry);
  };
  const box = (w: number, h: number, l: number, x: number, y: number, z: number, tint: number) =>
    paint(new THREE.BoxGeometry(w, h, l).translate(x, y, z), tint);
  box(0.85, 0.28, 2, 0, 0.26, 0, color);
  box(0.48, 0.2, 0.55, 0, 0.46, -0.05, 0x111318);
  box(1.4, 0.05, 0.22, 0, 0.68, -1.15, 0xe8ecf2);
  paint(new THREE.ConeGeometry(0.22, 1.1, 6).rotateX(Math.PI / 2).translate(0, 0.22, 1.55), color);
  box(1.7, 0.04, 0.28, 0, 0.1, 2, 0xe8ecf2);
  for (const x of [-0.76, 0.76]) {
    for (const z of [-1.15, 1.2]) {
      paint(new THREE.CylinderGeometry(0.31, 0.31, 0.32, 8).rotateZ(Math.PI / 2).translate(x, 0.31, z), 0x15171a);
    }
  }
  const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ vertexColors: true }));
  parts.forEach((part) => part.dispose());
  const group = new THREE.Group();
  group.add(mesh);
  group.scale.setScalar(1.05);
  return group;
}

/** Authentic open-wheel F1 silhouette — pointed nose, halo, multi-element aero. */
export function createF1CarMesh(color = 0xe10600, detailed = true): THREE.Group {
  if (!detailed) return createSimpleCarMesh(color);

  const group = new THREE.Group();

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color,
    metalness: 0.62,
    roughness: 0.14,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    reflectivity: 0.7,
  });
  const carbonMat = new THREE.MeshPhysicalMaterial({
    color: 0x0c0e12,
    metalness: 0.78,
    roughness: 0.28,
    clearcoat: 0.55,
    clearcoatRoughness: 0.3,
  });
  const whiteMat = new THREE.MeshPhysicalMaterial({
    color: 0xf5f7fb,
    metalness: 0.22,
    roughness: 0.24,
    clearcoat: 0.85,
    clearcoatRoughness: 0.15,
  });
  const yellowMat = new THREE.MeshStandardMaterial({
    color: 0xf5c518,
    roughness: 0.45,
    metalness: 0.15,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x050506,
    roughness: 0.96,
    metalness: 0.02,
  });
  const rimMat = new THREE.MeshPhysicalMaterial({
    color: 0xc8ced8,
    metalness: 0.96,
    roughness: 0.14,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a121c,
    metalness: 0.1,
    roughness: 0.04,
    transparent: true,
    opacity: 0.78,
  });
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0xff1a1a,
    emissive: new THREE.Color(0xff0000),
    emissiveIntensity: 2.2,
  });
  const sponsorMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.4,
    metalness: 0.2,
  });

  // Pointed nose cone (modern F1)
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.26, 1.65, 12), bodyMat);
  nose.rotation.x = -Math.PI / 2;
  nose.position.set(0, 0.24, 1.85);
  group.add(nose);
  const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), carbonMat);
  noseTip.position.set(0, 0.24, 2.68);
  group.add(noseTip);
  const nosePillars = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 0.7), carbonMat);
  nosePillars.position.set(0, 0.16, 2.15);
  group.add(nosePillars);

  // Monocoque / survival cell
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.32, 1.85), bodyMat);
  chassis.position.set(0, 0.3, 0.05);
  group.add(chassis);
  const undercut = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.12, 1.5), carbonMat);
  undercut.position.set(0, 0.14, -0.05);
  group.add(undercut);

  // Cockpit + halo
  const cockpit = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.26, 0.7), carbonMat);
  cockpit.position.set(0, 0.52, -0.05);
  group.add(cockpit);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, 0.32), glassMat);
  visor.position.set(0, 0.64, 0.12);
  group.add(visor);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.028, 10, 24, Math.PI), whiteMat);
  halo.rotation.x = Math.PI / 2;
  halo.position.set(0, 0.72, 0);
  group.add(halo);
  const haloStem = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.035, 0.34, 8), whiteMat);
  haloStem.position.set(0, 0.58, -0.2);
  group.add(haloStem);

  // Mirrors on stalks
  for (const side of [-1, 1]) {
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.22), carbonMat);
    stalk.position.set(side * 0.42, 0.58, 0.28);
    stalk.rotation.y = side * 0.2;
    group.add(stalk);
    const mir = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 0.08), carbonMat);
    mir.position.set(side * 0.58, 0.62, 0.38);
    group.add(mir);
  }

  // Engine cover + shark fin + airbox
  const engine = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.38, 1.05), bodyMat);
  engine.position.set(0, 0.4, -1.0);
  group.add(engine);
  const airbox = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.15, 0.42, 10), carbonMat);
  airbox.position.set(0, 0.72, -0.82);
  group.add(airbox);
  const shark = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.28, 0.7), carbonMat);
  shark.position.set(0, 0.62, -1.15);
  group.add(shark);

  // Sidepods (undercut / bottle shape)
  for (const side of [-1, 1]) {
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.28, 1.25), bodyMat);
    pod.position.set(side * 0.58, 0.26, -0.15);
    group.add(pod);
    const inlet = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.18), carbonMat);
    inlet.position.set(side * 0.58, 0.3, 0.55);
    group.add(inlet);
    const barge = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, 0.85), carbonMat);
    barge.position.set(side * 0.82, 0.2, 0.45);
    group.add(barge);
  }

  // Front wing — 3 elements + endplates
  const fwY = 0.09;
  const fwZ = 2.35;
  group.add(makeWing(1.98, 0.035, 0.3, whiteMat, 0, fwY, fwZ));
  group.add(makeWing(1.78, 0.028, 0.16, whiteMat, 0, fwY + 0.08, fwZ - 0.12, -0.28));
  group.add(makeWing(1.55, 0.025, 0.12, whiteMat, 0, fwY + 0.14, fwZ - 0.2, -0.4));
  for (const side of [-1, 1]) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.36, 0.42), carbonMat);
    plate.position.set(side * 0.98, 0.24, fwZ);
    group.add(plate);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.35), carbonMat);
    foot.position.set(side * 0.9, 0.06, fwZ);
    group.add(foot);
  }

  // Rear wing — DRS main + flap + beam wing
  const rwZ = -1.72;
  group.add(makeWing(1.55, 0.04, 0.24, whiteMat, 0, 0.95, rwZ));
  group.add(makeWing(1.4, 0.032, 0.16, whiteMat, 0, 1.06, rwZ + 0.06, 0.15));
  group.add(makeWing(1.25, 0.03, 0.18, whiteMat, 0, 0.7, rwZ));
  for (const side of [-1, 1]) {
    const end = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.55, 0.3), carbonMat);
    end.position.set(side * 0.78, 0.88, rwZ);
    group.add(end);
  }

  // Floor + diffuser strakes
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.035, 2.6), carbonMat);
  floor.position.set(0, 0.085, 0.02);
  group.add(floor);
  for (let i = -2; i <= 2; i++) {
    const strake = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.32), carbonMat);
    strake.position.set(i * 0.22, 0.14, -1.55);
    group.add(strake);
  }

  // Livery / number
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 2.0), whiteMat);
  stripe.position.set(0, 0.48, 0.05);
  group.add(stripe);
  const numPlate = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.04), sponsorMat);
  numPlate.position.set(0, 0.48, 0.85);
  group.add(numPlate);

  // Rain light
  const rain = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.05), ledMat);
  rain.position.set(0, 0.52, -1.78);
  group.add(rain);

  // Wheels — wider F1 slicks + compound stripe
  const tireGeo = new THREE.CylinderGeometry(0.355, 0.355, 0.38, 20);
  const rimGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.4, 14);
  const stripeGeo = new THREE.TorusGeometry(0.355, 0.018, 6, 24);
  const axles: [number, number, number][] = [
    [-0.78, 0.355, 1.25],
    [0.78, 0.355, 1.25],
    [-0.78, 0.355, -1.2],
    [0.78, 0.355, -1.2],
  ];
  const spokeGeo = new THREE.BoxGeometry(0.1, 0.032, 0.27);
  for (const [i, [x, y, z]] of axles.entries()) {
    const steeringKnuckle = new THREE.Group();
    steeringKnuckle.name = `steering-knuckle-${i}`;
    steeringKnuckle.position.set(x, y, z);
    const wheel = new THREE.Group();
    wheel.name = `wheel-spin-${i}`;
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.rotation.z = Math.PI / 2;
    const rim = new THREE.Mesh(rimGeo, carbonMat);
    rim.rotation.z = Math.PI / 2;
    const band = new THREE.Mesh(stripeGeo, yellowMat);
    band.rotation.y = Math.PI / 2;
    band.position.x = Math.sign(x) * 0.167;
    wheel.add(tire, rim, band);
    for (let spoke = 0; spoke < 5; spoke++) {
      const spokeMesh = new THREE.Mesh(spokeGeo, rimMat);
      spokeMesh.rotation.x = spoke * Math.PI / 5;
      spokeMesh.position.x = Math.sign(x) * 0.187;
      wheel.add(spokeMesh);
    }
    steeringKnuckle.add(wheel);
    group.add(steeringKnuckle);
  }

  // Pushrod / wishbone suspension
  const rodGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.55, 5);
  for (const z of [1.1, -1.05]) {
    for (const side of [-1, 1]) {
      const upper = new THREE.Mesh(rodGeo, carbonMat);
      upper.position.set(side * 0.4, 0.42, z);
      upper.rotation.z = side * 0.85;
      group.add(upper);
      const lower = new THREE.Mesh(rodGeo, carbonMat);
      lower.position.set(side * 0.4, 0.22, z);
      lower.rotation.z = side * 1.05;
      group.add(lower);
    }
  }

  // Exhaust tips
  for (const side of [-1, 1]) {
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.12, 8), carbonMat);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(side * 0.18, 0.28, -1.55);
    group.add(tip);
  }

  group.scale.setScalar(1.18);
  return group;
}

function makeWing(
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  rx = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  if (rx) m.rotation.x = rx;
  return m;
}
