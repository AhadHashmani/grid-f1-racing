import * as THREE from "three";

/** Lightweight mesh for training swarms — fewer draws, no shadows. */
export function createSimpleCarMesh(color = 0xe10600): THREE.Group {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshLambertMaterial({ color });
  const darkMat = new THREE.MeshLambertMaterial({ color: 0x111318 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.32, 2.2), bodyMat);
  body.position.y = 0.28;
  group.add(body);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.22, 0.6), darkMat);
  cabin.position.set(0, 0.5, -0.05);
  group.add(cabin);

  const wing = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.06, 0.25), darkMat);
  wing.position.set(0, 0.72, -1.2);
  group.add(wing);

  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.18, 0.9), bodyMat);
  nose.position.set(0, 0.22, 1.2);
  group.add(nose);

  group.scale.setScalar(1.05);
  return group;
}

/** Detailed race car — cleaner F1 silhouette with glossy livery. */
export function createF1CarMesh(color = 0xe10600, detailed = true): THREE.Group {
  if (!detailed) return createSimpleCarMesh(color);

  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color,
    metalness: 0.72,
    roughness: 0.22,
    envMapIntensity: 1.1,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x12141a,
    metalness: 0.55,
    roughness: 0.38,
  });
  const whiteMat = new THREE.MeshStandardMaterial({
    color: 0xf2f4f8,
    metalness: 0.35,
    roughness: 0.32,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x0a0a0c,
    roughness: 0.92,
    metalness: 0.04,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xb8bec8,
    metalness: 0.85,
    roughness: 0.25,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1a2230,
    metalness: 0.9,
    roughness: 0.12,
    transparent: true,
    opacity: 0.72,
  });

  // Pointed nose cone
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 1.35), bodyMat);
  nose.position.set(0, 0.26, 1.55);
  nose.scale.set(1, 1, 1);
  group.add(nose);
  const noseTip = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.55), bodyMat);
  noseTip.position.set(0, 0.22, 2.25);
  group.add(noseTip);

  // Main chassis / monocoque
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.34, 2.15), bodyMat);
  chassis.position.set(0, 0.3, 0.05);
  group.add(chassis);

  // Cockpit + halo
  const cockpit = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.26, 0.72), carbonMat);
  cockpit.position.set(0, 0.52, -0.05);
  group.add(cockpit);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.35), glassMat);
  visor.position.set(0, 0.62, 0.12);
  group.add(visor);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.035, 8, 16, Math.PI), whiteMat);
  halo.rotation.x = Math.PI / 2;
  halo.position.set(0, 0.7, -0.02);
  group.add(halo);

  // Engine cover
  const engine = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.38, 0.95), bodyMat);
  engine.position.set(0, 0.4, -1.05);
  group.add(engine);
  const airbox = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 0.35), carbonMat);
  airbox.position.set(0, 0.68, -0.85);
  group.add(airbox);

  // Front wing assembly
  const frontWing = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.05, 0.38), whiteMat);
  frontWing.position.set(0, 0.1, 2.15);
  group.add(frontWing);
  const fwPlateL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.28, 0.36), carbonMat);
  fwPlateL.position.set(-0.9, 0.22, 2.15);
  group.add(fwPlateL);
  const fwPlateR = fwPlateL.clone();
  fwPlateR.position.x = 0.9;
  group.add(fwPlateR);

  // Rear wing
  const rearWing = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.05, 0.28), whiteMat);
  rearWing.position.set(0, 0.92, -1.62);
  group.add(rearWing);
  const rearLower = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.04, 0.22), whiteMat);
  rearLower.position.set(0, 0.72, -1.62);
  group.add(rearLower);
  const endL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.52, 0.3), carbonMat);
  endL.position.set(-0.76, 0.78, -1.62);
  group.add(endL);
  const endR = endL.clone();
  endR.position.x = 0.76;
  group.add(endR);

  // Sidepods
  const podL = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.26, 1.35), bodyMat);
  podL.position.set(-0.58, 0.26, -0.1);
  group.add(podL);
  const podR = podL.clone();
  podR.position.x = 0.58;
  group.add(podR);

  // Floor / bargeboard hint
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.04, 2.4), carbonMat);
  floor.position.set(0, 0.1, 0.05);
  group.add(floor);

  // Number plate stripe
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 2.0), whiteMat);
  stripe.position.set(0, 0.5, 0.1);
  group.add(stripe);

  // Wheels + rims
  const tireGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.32, 14);
  const rimGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.34, 10);
  const positions: [number, number, number][] = [
    [-0.72, 0.34, 1.2],
    [0.72, 0.34, 1.2],
    [-0.72, 0.34, -1.2],
    [0.72, 0.34, -1.2],
  ];
  for (const [x, y, z] of positions) {
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.rotation.z = Math.PI / 2;
    tire.position.set(x, y, z);
    group.add(tire);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.rotation.z = Math.PI / 2;
    rim.position.set(x, y, z);
    group.add(rim);
  }

  group.scale.setScalar(1.08);
  return group;
}
