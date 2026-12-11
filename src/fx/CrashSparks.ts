import * as THREE from "three";

type Spark = {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
};

type Smoke = { sprite: THREE.Sprite; life: number; vx: number; vz: number };

/** Heat streaks and dust at the wall contact, independent of car movement. */
export class CrashSparks {
  group = new THREE.Group();
  private pool: Spark[] = [];
  private smoke: Smoke[] = [];
  private direction = new THREE.Vector3();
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
    const size = 48;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const gradient = ctx.createRadialGradient(24, 24, 0, 24, 24, 24);
      gradient.addColorStop(0, "rgba(210,211,212,0.55)");
      gradient.addColorStop(0.5, "rgba(170,174,179,0.28)");
      gradient.addColorStop(1, "rgba(135,140,148,0)");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, size, size);
      const texture = new THREE.CanvasTexture(canvas);
      for (let i = 0; i < 18; i++) {
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthWrite: false }));
        sprite.visible = false;
        this.group.add(sprite);
        this.smoke.push({ sprite, life: 0, vx: 0, vz: 0 });
      }
    }
  }

  burst(x: number, y: number, z: number, nx: number, nz: number, intensity = 1) {
    const count = Math.min(this.max, Math.floor(4 + intensity * 21));
    let used = 0;
    for (const s of this.pool) {
      if (s.life > 0) continue;
      const spread = (Math.random() - 0.5) * 2.2;
      const along = (Math.random() - 0.5) * 1.4;
      // Spray away from wall (+ a bit of upward)
      s.vx = -nx * (4 + Math.random() * 8) + -nz * along + nx * spread * 0.2;
      s.vz = -nz * (4 + Math.random() * 8) + nx * along + nz * spread * 0.2;
      s.vy = 3 + Math.random() * 7 * intensity;
      s.life = 0.19 + Math.random() * 0.38;
      s.mesh.position.set(x - nx * 0.06, y + 0.15, z - nz * 0.06);
      s.mesh.visible = true;
      (s.mesh.material as THREE.MeshBasicMaterial).color.setHex(
        Math.random() > 0.45 ? 0xffcc55 : 0xff6622,
      );
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = 1;
      used++;
      if (used >= count) break;
    }
    if (intensity < 0.42) return;
    let remaining = Math.ceil(2 + intensity * 3);
    for (const puff of this.smoke) {
      if (puff.life > 0) continue;
      const drift = (Math.random() - 0.5) * 1.2;
      puff.vx = -nx * 1.5 + nz * drift;
      puff.vz = -nz * 1.5 - nx * drift;
      puff.life = 0.85;
      puff.sprite.position.set(x, y + 0.2, z);
      puff.sprite.scale.setScalar(0.42);
      puff.sprite.material.opacity = 0.7;
      puff.sprite.visible = true;
      if (--remaining === 0) break;
    }
  }

  update(dt: number) {
    for (const s of this.pool) {
      if (s.life <= 0) continue;
      s.life -= dt;
      s.vy -= 25 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      this.direction.set(s.vx, s.vy, s.vz).add(s.mesh.position);
      s.mesh.lookAt(this.direction);
      s.mesh.scale.z = 0.5 + Math.hypot(s.vx, s.vy, s.vz) * 0.09;
      const mat = s.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0, s.life * 2.2);
      if (s.life <= 0) s.mesh.visible = false;
    }
    for (const puff of this.smoke) {
      if (puff.life <= 0) continue;
      puff.life -= dt;
      puff.sprite.position.x += puff.vx * dt;
      puff.sprite.position.y += dt * 0.34;
      puff.sprite.position.z += puff.vz * dt;
      puff.sprite.scale.setScalar(1.85 - Math.max(0, puff.life) * 1.65);
      puff.sprite.material.opacity = Math.max(0, puff.life * 0.82);
      if (puff.life <= 0) puff.sprite.visible = false;
    }
  }
}
