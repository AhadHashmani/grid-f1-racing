import * as THREE from "three";
import type Jolt from "jolt-physics";

type Piece = { id: Jolt.BodyID; mesh: THREE.Mesh; life: number };

export type DebrisBurst = {
  x: number; y: number; z: number;
  nx: number; nz: number;
  strength: number;
  pitch: number;
  yaw: number;
};

const capacity = 24;

export class JoltDebris {
  readonly group = new THREE.Group();
  private readonly world: Jolt.JoltInterface;
  private readonly bodies: Jolt.BodyInterface;
  private readonly pieces: Piece[] = [];
  private readonly geometry = new THREE.BoxGeometry(0.1, 0.055, 0.16);
  private readonly material = new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.65 });
  private readonly shape: Jolt.BoxShape;
  private readonly floor: Jolt.BodyID;
  private readonly position: Jolt.RVec3;
  private readonly rotation: Jolt.Quat;
  private readonly roadRotation = new THREE.Quaternion();
  private readonly api: typeof Jolt;

  constructor(api: typeof Jolt) {
    this.api = api;
    const jolt = this.api;
    const settings = new jolt.JoltSettings();
    settings.mMaxBodies = capacity + 4;
    settings.mMaxWorkerThreads = 0;
    const objectFilter = new jolt.ObjectLayerPairFilterTable(2);
    objectFilter.EnableCollision(0, 1);
    const broadPhase = new jolt.BroadPhaseLayerInterfaceTable(2, 2);
    const stationary = new jolt.BroadPhaseLayer(0);
    const moving = new jolt.BroadPhaseLayer(1);
    broadPhase.MapObjectToBroadPhaseLayer(0, stationary);
    broadPhase.MapObjectToBroadPhaseLayer(1, moving);
    jolt.destroy(stationary);
    jolt.destroy(moving);
    settings.mObjectLayerPairFilter = objectFilter;
    settings.mBroadPhaseLayerInterface = broadPhase;
    settings.mObjectVsBroadPhaseLayerFilter = new jolt.ObjectVsBroadPhaseLayerFilterTable(broadPhase, 2, objectFilter, 2);
    this.world = new jolt.JoltInterface(settings);
    jolt.destroy(settings);
    this.bodies = this.world.GetPhysicsSystem().GetBodyInterface();
    this.position = new jolt.RVec3(0, 0, 0);
    this.rotation = new jolt.Quat(0, 0, 0, 1);
    this.shape = this.box(0.05, 0.0275, 0.08);
    this.shape.AddRef();
    const floorSettings = new jolt.BodyCreationSettings(
      this.box(10, 0.18, 10), this.position, this.rotation, jolt.EMotionType_Static, 0,
    );
    this.floor = this.createBody(floorSettings, jolt.EActivation_DontActivate);
    jolt.destroy(floorSettings);
  }

  burst(contact: DebrisBurst) {
    const jolt = this.api;
    this.roadRotation.setFromEuler(new THREE.Euler(-contact.pitch, contact.yaw, 0, "YXZ"));
    const { x, y, z, w } = this.roadRotation;
    const floorPosition = new jolt.RVec3(contact.x, contact.y - 0.18, contact.z);
    const floorRotation = new jolt.Quat(x, y, z, w);
    this.bodies.SetPositionAndRotation(this.floor, floorPosition, floorRotation, jolt.EActivation_DontActivate);
    jolt.destroy(floorPosition);
    jolt.destroy(floorRotation);

    const count = Math.min(capacity - this.pieces.length, Math.floor(3 + 7 * contact.strength));
    for (let i = 0; i < count; i++) {
      const spread = (Math.random() - 0.5) * 5;
      const speed = 1.4 + contact.strength * 4 + Math.random() * 2;
      const position = new jolt.RVec3(contact.x - contact.nx * 0.16, contact.y + 0.18 + i * 0.012,
        contact.z - contact.nz * 0.16);
      const settings = new jolt.BodyCreationSettings(this.shape, position, this.rotation, jolt.EMotionType_Dynamic, 1);
      settings.mRestitution = 0.27;
      settings.mFriction = 0.56;
      const id = this.createBody(settings, jolt.EActivation_Activate);
      const velocity = new jolt.Vec3(-contact.nx * speed - contact.nz * spread,
        1.3 + Math.random() * 2.8, -contact.nz * speed + contact.nx * spread);
      const spin = new jolt.Vec3(4 + Math.random() * 12, spread * 2, 5 + Math.random() * 9);
      this.bodies.SetLinearAndAngularVelocity(id, velocity, spin);
      jolt.destroy(settings);
      jolt.destroy(position);
      jolt.destroy(velocity);
      jolt.destroy(spin);
      const mesh = new THREE.Mesh(this.geometry, this.material);
      mesh.position.set(contact.x, contact.y + 0.18, contact.z);
      this.group.add(mesh);
      this.pieces.push({ id, mesh, life: 0.8 + Math.random() * 0.5 });
    }
  }

  update(dt: number) {
    if (!this.pieces.length || dt <= 0) return;
    this.world.Step(dt, dt > 1 / 55 ? 2 : 1);
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const piece = this.pieces[i];
      piece.life -= dt;
      if (piece.life <= 0) {
        this.remove(piece);
        this.pieces.splice(i, 1);
      } else {
        this.bodies.GetPositionAndRotation(piece.id, this.position, this.rotation);
        piece.mesh.position.set(this.position.GetX(), this.position.GetY(), this.position.GetZ());
        piece.mesh.quaternion.set(this.rotation.GetX(), this.rotation.GetY(), this.rotation.GetZ(), this.rotation.GetW());
      }
    }
  }

  clear() {
    this.pieces.forEach((piece) => this.remove(piece));
    this.pieces.length = 0;
  }

  dispose() {
    this.clear();
    this.bodies.RemoveBody(this.floor);
    this.bodies.DestroyBody(this.floor);
    this.api.destroy(this.floor);
    this.api.destroy(this.position);
    this.api.destroy(this.rotation);
    this.shape.Release();
    this.api.destroy(this.world);
    this.geometry.dispose();
    this.material.dispose();
  }

  private createBody(settings: Jolt.BodyCreationSettings, activation: Jolt.EActivation) {
    const body = this.bodies.CreateBody(settings);
    const id = new this.api.BodyID(body.GetID().GetIndexAndSequenceNumber());
    this.bodies.AddBody(id, activation);
    return id;
  }

  private remove(piece: Piece) {
    this.bodies.RemoveBody(piece.id);
    this.bodies.DestroyBody(piece.id);
    this.api.destroy(piece.id);
    this.group.remove(piece.mesh);
  }

  private box(x: number, y: number, z: number) {
    const half = new this.api.Vec3(x, y, z);
    const box = new this.api.BoxShape(half, 0.008);
    this.api.destroy(half);
    return box;
  }
}
