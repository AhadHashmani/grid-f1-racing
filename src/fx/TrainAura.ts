import * as THREE from "three";

/** One batched ring layer and a trail for the focused car. */
export class TrainAura {
  readonly group = new THREE.Group();
  private readonly rings: THREE.InstancedMesh;
  private readonly trail: THREE.Line;
  private readonly points = new Float32Array(14 * 3);
  private readonly matrix = new THREE.Object3D();
  private readonly color = new THREE.Color();
  private focus = -1;
  private samples = 0;

  constructor(capacity: number) {
    const ring = new THREE.RingGeometry(0.78, 1.03, 20).rotateX(-Math.PI / 2);
    this.rings = new THREE.InstancedMesh(ring, new THREE.MeshBasicMaterial({
      side: THREE.DoubleSide, transparent: true, opacity: 0.55, depthWrite: false,
    }), capacity);
    this.rings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.rings.frustumCulled = false;
    this.trail = new THREE.Line(new THREE.BufferGeometry().setAttribute("position",
      new THREE.BufferAttribute(this.points, 3).setUsage(THREE.DynamicDrawUsage)),
    new THREE.LineBasicMaterial({ color: 0x75ded1, transparent: true, opacity: 0.65, depthWrite: false }));
    this.trail.frustumCulled = false;
    this.group.add(this.rings, this.trail);
    this.clear();
  }

  setVisible(visible: boolean) { this.group.visible = visible; }

  updateCar(i: number, x: number, y: number, z: number, alive: boolean, isLeader: boolean, fitness: number) {
    if (i >= this.rings.instanceMatrix.count) return;
    this.rings.count = Math.max(this.rings.count, i + 1);
    this.matrix.position.set(x, y + 0.08, z);
    this.matrix.scale.setScalar(alive ? isLeader ? 1.45 : 0.85 : 0);
    this.matrix.updateMatrix();
    this.rings.setMatrixAt(i, this.matrix.matrix);
    this.rings.setColorAt(i, this.color.setHex(isLeader ? 0x8fffee : fitness > 0.65 ? 0x8fadd0 : 0xe3a16a));
    this.rings.instanceMatrix.needsUpdate = true;
    if (this.rings.instanceColor) this.rings.instanceColor.needsUpdate = true;
    if (!isLeader) {
      if (this.focus === i) this.clearTrail();
      return;
    }
    const tail = Math.max(0, (this.samples - 1) * 3);
    if (this.focus !== i || Math.hypot(this.points[tail] - x, this.points[tail + 2] - z) > 10) this.clearTrail();
    this.focus = i;
    if (this.samples === 14) this.points.copyWithin(0, 3);
    else this.samples++;
    this.points.set([x, y + 0.17, z], (this.samples - 1) * 3);
    this.trail.geometry.setDrawRange(0, this.samples);
    this.trail.geometry.attributes.position.needsUpdate = true;
    this.trail.visible = this.samples > 1;
  }

  private clearTrail() {
    this.focus = -1;
    this.samples = 0;
    this.trail.visible = false;
  }

  clear() {
    this.rings.count = 0;
    this.clearTrail();
  }
}
