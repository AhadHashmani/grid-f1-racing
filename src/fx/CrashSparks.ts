import * as THREE from "three";

type Spark = {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
};

/** Short burst of sparks / debris on barrier contact. */
export class CrashSparks {
  group = new THREE.Group();
  private pool: Spark[] = [];
  private mat = new THREE.MeshBasicMaterial({
    color: 0xffaa44,
    transparent: true,
    opacity: 1,
  });
  private geo = new THREE.BoxGeometry(0.08, 0.08, 0.22);

  private max: number;

  constructor(max = 48) {
    this.max = max;
    for (let i = 0; i < max; i++) {
      const mesh = new THREE.Mesh(this.geo, this.mat.clone());
      mesh.visible = false;
      this.group.add(mesh);
      this.pool.push({ mesh, vx: 0, vy: 0, vz: 0, life: 0 });
    }
  }

  burst(x: number, y: number, z: number, nx: number, nz: number, intensity = 1) {
    const count = Math.min(this.max, Math.floor(10 + intensity * 18));
    let used = 0;
    for (const s of this.pool) {
      if (s.life > 0) continue;
      const spread = (Math.random() - 0.5) * 2.2;
      const along = (Math.random() - 0.5) * 1.4;
      // Spray away from wall (+ a bit of upward)
      s.vx = -nx * (4 + Math.random() * 8) + -nz * along + nx * spread * 0.2;
      s.vz = -nz * (4 + Math.random() * 8) + nx * along + nz * spread * 0.2;
      s.vy = 3 + Math.random() * 7 * intensity;
      s.life = 0.35 + Math.random() * 0.45;
      s.mesh.position.set(x, y + 0.4, z);
      s.mesh.visible = true;
      (s.mesh.material as THREE.MeshBasicMaterial).color.setHex(
        Math.random() > 0.45 ? 0xffcc55 : 0xff6622,
      );
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = 1;
      used++;
      if (used >= count) break;
    }
  }

  update(dt: number) {
    for (const s of this.pool) {
      if (s.life <= 0) continue;
      s.life -= dt;
      s.vy -= 18 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      s.mesh.rotation.x += dt * 12;
      s.mesh.rotation.z += dt * 9;
      const mat = s.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0, s.life * 2.2);
      if (s.life <= 0) s.mesh.visible = false;
    }
  }
}
