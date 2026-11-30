import * as THREE from "three";

/** Soft neon rings + trail ribbons under the training swarm. */
export class TrainAura {
  group = new THREE.Group();
  private rings: THREE.Mesh[] = [];
  private trails: THREE.Line[] = [];
  private trailHist: THREE.Vector3[][] = [];
  private readonly histLen = 14;

  private capacity: number;

  constructor(capacity = 64) {
    this.capacity = capacity;
    const ringGeo = new THREE.RingGeometry(0.55, 0.85, 24);
    const trailGeo = new THREE.BufferGeometry();
    for (let i = 0; i < capacity; i++) {
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x00d2be,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.visible = false;
      this.rings.push(ring);
      this.group.add(ring);

      const positions = new Float32Array(this.histLen * 3);
      const geo = trailGeo.clone();
      geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const lineMat = new THREE.LineBasicMaterial({
        color: 0x00d2be,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      });
      const line = new THREE.Line(geo, lineMat);
      line.visible = false;
      this.trails.push(line);
      this.group.add(line);
      this.trailHist.push([]);
    }
  }

  setVisible(v: boolean) {
    this.group.visible = v;
  }

  /**
   * @param fitness 0..1 relative ranking for color
   */
  updateCar(
    i: number,
    x: number,
    y: number,
    z: number,
    alive: boolean,
    isLeader: boolean,
    fitness: number,
  ) {
    if (i >= this.capacity) return;
    const ring = this.rings[i];
    const trail = this.trails[i];
    if (!alive) {
      ring.visible = false;
      trail.visible = false;
      this.trailHist[i].length = 0;
      return;
    }
    ring.visible = true;
    ring.position.set(x, y + 0.04, z);
    const scale = isLeader ? 1.35 : 0.75 + fitness * 0.4;
    ring.scale.setScalar(scale);
    const mat = ring.material as THREE.MeshBasicMaterial;
    mat.color.setHSL(0.48 - fitness * 0.48, 0.9, isLeader ? 0.55 : 0.42);
    mat.opacity = isLeader ? 0.85 : 0.35 + fitness * 0.35;

    const hist = this.trailHist[i];
    hist.push(new THREE.Vector3(x, y + 0.2, z));
    if (hist.length > this.histLen) hist.shift();
    const pos = trail.geometry.attributes.position as THREE.BufferAttribute;
    for (let h = 0; h < this.histLen; h++) {
      const p = hist[Math.min(h, hist.length - 1)] ?? hist[0];
      if (!p) {
        pos.setXYZ(h, x, y, z);
      } else {
        pos.setXYZ(h, p.x, p.y, p.z);
      }
    }
    pos.needsUpdate = true;
    trail.visible = hist.length > 2;
    const lm = trail.material as THREE.LineBasicMaterial;
    lm.color.copy(mat.color);
    lm.opacity = isLeader ? 0.7 : 0.3;
  }

  clear() {
    for (let i = 0; i < this.capacity; i++) {
      this.rings[i].visible = false;
      this.trails[i].visible = false;
      this.trailHist[i].length = 0;
    }
  }
}
