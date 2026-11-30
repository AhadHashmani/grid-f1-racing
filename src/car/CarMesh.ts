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

/** Showpiece F1 car — physical materials, multi-element aero, glossy livery. */
export function createF1CarMesh(color = 0xe10600, detailed = true): THREE.Group {
  if (!detailed) return createSimpleCarMesh(color);

  const group = new THREE.Group();

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color,
    metalness: 0.55,
    roughness: 0.18,
    clearcoat: 1,
    clearcoatRoughness: 0.12,
    reflectivity: 0.6,
  });
  const carbonMat = new THREE.MeshPhysicalMaterial({
    color: 0x0e1016,
    metalness: 0.7,
    roughness: 0.32,
    clearcoat: 0.4,
    clearcoatRoughness: 0.35,
  });
  const whiteMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4f6fa,
    metalness: 0.25,
    roughness: 0.28,
    clearcoat: 0.7,
    clearcoatRoughness: 0.2,
  });
  const accentMat = new THREE.MeshPhysicalMaterial({
    color: 0x00d2be,
    metalness: 0.4,
    roughness: 0.25,
    emissive: new THREE.Color(0x003832),
    emissiveIntensity: 0.25,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x08080a,
    roughness: 0.94,
    metalness: 0.02,
  });
  const rimMat = new THREE.MeshPhysicalMaterial({
    color: 0xd0d5de,
    metalness: 0.95,
    roughness: 0.18,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x101820,
    metalness: 0.15,
    roughness: 0.05,
    transmission: 0.35,
    transparent: true,
    opacity: 0.85,
    thickness: 0.2,
  });
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0xff2222,
    emissive: new THREE.Color(0xff0000),
    emissiveIntensity: 1.4,
  });

  // Sculpted nose
  const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.28, 1.5, 10), bodyMat);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 0.26, 1.7);
  group.add(nose);
  const noseBridge = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.2, 0.9), bodyMat);
  noseBridge.position.set(0, 0.28, 1.15);
  group.add(noseBridge);

  // Monocoque
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.36, 2.05), bodyMat);
  chassis.position.set(0, 0.32, 0);
  group.add(chassis);

  // Cockpit tub + halo + visor
  const cockpit = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.28, 0.78), carbonMat);
  cockpit.position.set(0, 0.54, -0.02);
  group.add(cockpit);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.38), glassMat);
  visor.position.set(0, 0.66, 0.14);
  group.add(visor);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.032, 10, 20, Math.PI), whiteMat);
  halo.rotation.x = Math.PI / 2;
  halo.position.set(0, 0.74, 0);
  group.add(halo);
  const haloPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.32, 8), whiteMat);
  haloPillar.position.set(0, 0.62, -0.22);
  group.add(haloPillar);

  // Mirrors
  const mirL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.1), carbonMat);
  mirL.position.set(-0.55, 0.62, 0.35);
  group.add(mirL);
  const mirR = mirL.clone();
  mirR.position.x = 0.55;
  group.add(mirR);

  // Engine cover + airbox
  const engine = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.42, 1.0), bodyMat);
  engine.position.set(0, 0.42, -1.05);
  group.add(engine);
  const airbox = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.38, 10), carbonMat);
  airbox.position.set(0, 0.72, -0.88);
  group.add(airbox);

  // Multi-element front wing
  const fwMain = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.04, 0.32), whiteMat);
  fwMain.position.set(0, 0.1, 2.28);
  group.add(fwMain);
  const fwFlap = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.03, 0.18), whiteMat);
  fwFlap.position.set(0, 0.18, 2.18);
  fwFlap.rotation.x = -0.25;
  group.add(fwFlap);
  const fwPlateL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.34, 0.4), carbonMat);
  fwPlateL.position.set(-0.96, 0.24, 2.25);
  group.add(fwPlateL);
  const fwPlateR = fwPlateL.clone();
  fwPlateR.position.x = 0.96;
  group.add(fwPlateR);

  // Rear wing (DRS-style dual element)
  const rwMain = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.045, 0.26), whiteMat);
  rwMain.position.set(0, 0.98, -1.68);
  group.add(rwMain);
  const rwFlap = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.035, 0.18), whiteMat);
  rwFlap.position.set(0, 1.08, -1.62);
  group.add(rwFlap);
  const rwLower = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.035, 0.2), whiteMat);
  rwLower.position.set(0, 0.74, -1.68);
  group.add(rwLower);
  const endL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.58, 0.32), carbonMat);
  endL.position.set(-0.8, 0.86, -1.66);
  group.add(endL);
  const endR = endL.clone();
  endR.position.x = 0.8;
  group.add(endR);

  // Sidepods + bargeboards
  const podL = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 1.4), bodyMat);
  podL.position.set(-0.6, 0.28, -0.08);
  group.add(podL);
  const podR = podL.clone();
  podR.position.x = 0.6;
  group.add(podR);
  const bargeL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.9), carbonMat);
  bargeL.position.set(-0.85, 0.22, 0.55);
  group.add(bargeL);
  const bargeR = bargeL.clone();
  bargeR.position.x = 0.85;
  group.add(bargeR);

  // Floor + diffuser
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.04, 2.55), carbonMat);
  floor.position.set(0, 0.1, 0.05);
  group.add(floor);
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.16, 0.35), carbonMat);
  diffuser.position.set(0, 0.16, -1.55);
  group.add(diffuser);

  // Livery stripe + number circle
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.045, 2.1), whiteMat);
  stripe.position.set(0, 0.52, 0.05);
  group.add(stripe);
  const accentStripe = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 1.6), accentMat);
  accentStripe.position.set(0.22, 0.52, 0.1);
  group.add(accentStripe);

  // Rear rain light
  const rainLight = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.06), ledMat);
  rainLight.position.set(0, 0.55, -1.72);
  group.add(rainLight);

  // Wheels
  const tireGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.34, 18);
  const rimGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.36, 12);
  const hubGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.38, 8);
  const positions: [number, number, number][] = [
    [-0.74, 0.36, 1.22],
    [0.74, 0.36, 1.22],
    [-0.74, 0.36, -1.22],
    [0.74, 0.36, -1.22],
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
    const hub = new THREE.Mesh(hubGeo, whiteMat);
    hub.rotation.z = Math.PI / 2;
    hub.position.set(x, y, z);
    group.add(hub);
  }

  // Suspension wishbone hints
  const wishGeo = new THREE.BoxGeometry(0.55, 0.03, 0.03);
  for (const z of [1.05, -1.05]) {
    for (const side of [-1, 1]) {
      const w = new THREE.Mesh(wishGeo, carbonMat);
      w.position.set(side * 0.4, 0.28, z);
      w.rotation.z = side * 0.15;
      group.add(w);
    }
  }

  group.scale.setScalar(1.1);
  return group;
}
