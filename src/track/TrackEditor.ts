import * as THREE from "three";
import { TRACK_WIDTH } from "./defaultTrack";
import { sanitizeControlPoints, snapDraggedPoint } from "./layoutSanitize";
import type { ControlPoint, Track } from "./Track";

export class TrackEditor {
  enabled = false;
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 800);
  handles: THREE.Mesh[] = [];
  private handleGroup = new THREE.Group();
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private dragging: THREE.Mesh | null = null;
  private dragStart: ControlPoint | null = null;
  private dragPointer: number | null = null;
  private dragOffset = new THREE.Vector2();
  private handleScale = 1;
  private hovered: THREE.Mesh | null = null;
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private hit = new THREE.Vector3();
  private onChange: (() => void) | null = null;
  private onSnap: (() => void) | null = null;
  private track: Track;
  private dom: HTMLElement;
  private rings: THREE.Mesh[] = [];

  constructor(scene: THREE.Scene, track: Track, dom: HTMLElement) {
    this.track = track;
    this.dom = dom;
    this.camera.rotation.x = -Math.PI / 2;
    this.handleGroup.name = "editor-handles";
    scene.add(this.handleGroup);
    this.bind();
    this.rebuildHandles();
  }

  fitCamera(topInset: number, bottomInset: number) {
    // Keep the picture still while dragging so a handle follows the pointer.
    if (this.dragging) return;
    const bounds = new THREE.Box3().setFromPoints(this.track.samples.map((sample) => sample.position));
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const { width, height } = this.dom.getBoundingClientRect();
    if (!width || !height) return;

    const roadPadding = this.track.width + 8;
    const unitsPerPixel = Math.max(
      (size.x + roadPadding) / Math.max(1, width - 32),
      (size.z + roadPadding) / Math.max(1, height - topInset - bottomInset - 24),
    );
    this.handleScale = Math.max(1, unitsPerPixel * 2.5);
    const halfWidth = width * unitsPerPixel / 2;
    const halfHeight = height * unitsPerPixel / 2;
    this.camera.left = -halfWidth;
    this.camera.right = halfWidth;
    this.camera.top = halfHeight;
    this.camera.bottom = -halfHeight;
    this.camera.position.set(center.x, bounds.max.y + 120, center.z + (bottomInset - topInset) * unitsPerPixel / 2);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    this.handleGroup.visible = enabled;
    this.dom.style.cursor = enabled ? "grab" : "default";
    if (!enabled) {
      this.clearDrag();
      this.hovered = null;
    }
  }

  setOnChange(cb: () => void) {
    this.onChange = cb;
  }

  setOnSnap(cb: () => void) {
    this.onSnap = cb;
  }

  rebuildHandles() {
    this.clearDrag();
    this.hovered = null;
    while (this.handleGroup.children.length) {
      const child = this.handleGroup.children[0];
      this.handleGroup.remove(child);
      child.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        if (mesh.material) {
          if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
          else (mesh.material as THREE.Material).dispose();
        }
      });
    }
    this.handles = [];
    this.rings = [];

    const geo = new THREE.SphereGeometry(2.2, 24, 18);
    const ringGeo = new THREE.RingGeometry(2.6, 3.4, 32);

    this.track.controlPoints.forEach((p, i) => {
      const isStart = i === 0;
      const mat = new THREE.MeshStandardMaterial({
        color: isStart ? 0x00d2be : 0xff8700,
        emissive: isStart ? 0x00d2be : 0xff8700,
        emissiveIntensity: 0.55,
        metalness: 0.25,
        roughness: 0.35,
        depthTest: false,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(p.x, 2.4, p.z);
      mesh.renderOrder = 10;
      mesh.userData.index = i;
      this.handles.push(mesh);
      this.handleGroup.add(mesh);

      const ringMat = new THREE.MeshBasicMaterial({
        color: isStart ? 0x00d2be : 0xffc078,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthTest: false,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(p.x, 0.12, p.z);
      ring.renderOrder = 10;
      ring.userData.index = i;
      this.rings.push(ring);
      this.handleGroup.add(ring);
    });
  }

  /** Soft pulse so nodes stay obvious in edit mode. */
  updateVisuals(time: number) {
    if (!this.enabled) return;
    const pulse = 1 + Math.sin(time * 3.2) * 0.08;
    for (const handle of this.handles) {
      const hot = handle === this.dragging || handle === this.hovered;
      handle.scale.setScalar(this.handleScale * (hot ? 1.25 : pulse));
      const mat = handle.material as THREE.MeshStandardMaterial;
      mat.emissiveIntensity = hot ? 1.1 : 0.55;
    }
    for (const ring of this.rings) {
      const s = 1 + Math.sin(time * 3.2 + ring.userData.index) * 0.12;
      ring.scale.setScalar(this.handleScale * s);
    }
  }

  private bind() {
    this.dom.addEventListener("pointerdown", this.onPointerDown);
    this.dom.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("pointerup", this.onPointerUp);
    window.addEventListener("pointercancel", this.onPointerUp);
  }

  dispose() {
    this.clearDrag();
    this.dom.removeEventListener("pointerdown", this.onPointerDown);
    this.dom.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerup", this.onPointerUp);
    window.removeEventListener("pointercancel", this.onPointerUp);
  }

  private setPointer(event: PointerEvent) {
    const rect = this.dom.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private pickHandle(): THREE.Mesh | null {
    const { width, height } = this.dom.getBoundingClientRect();
    const projected = new THREE.Vector3();
    let best: THREE.Mesh | null = null;
    let bestDist = 18;
    for (const handle of this.handles) {
      projected.copy(handle.position).project(this.camera);
      const d = Math.hypot((projected.x - this.pointer.x) * width / 2, (projected.y - this.pointer.y) * height / 2);
      if (d < bestDist) {
        bestDist = d;
        best = handle;
      }
    }
    return best;
  }

  private onPointerDown = (event: PointerEvent) => {
    if (!this.enabled || this.dragging || event.button !== 0) return;
    this.setPointer(event);
    const handle = this.pickHandle();
    if (!handle) return;
    event.preventDefault();
    this.raycaster.setFromCamera(this.pointer, this.camera);
    if (!this.raycaster.ray.intersectPlane(this.plane, this.hit)) return;

    this.dragging = handle;
    this.dragStart = { ...this.track.controlPoints[handle.userData.index] };
    this.dragPointer = event.pointerId;
    this.dragOffset.set(handle.position.x - this.hit.x, handle.position.z - this.hit.z);
    this.dom.style.cursor = "grabbing";
    this.dom.setPointerCapture(event.pointerId);
  };

  private onPointerMove = (event: PointerEvent) => {
    if (!this.enabled || (this.dragPointer !== null && event.pointerId !== this.dragPointer)) return;
    this.setPointer(event);

    if (!this.dragging) {
      this.hovered = this.pickHandle();
      this.dom.style.cursor = this.hovered ? "grab" : "default";
      return;
    }

    this.raycaster.setFromCamera(this.pointer, this.camera);
    if (this.raycaster.ray.intersectPlane(this.plane, this.hit)) {
      const idx = this.dragging.userData.index as number;
      const points: ControlPoint[] = this.track.controlPoints.map((p) => ({ ...p }));
      const prev = this.dragStart ?? points[idx];
      // Snap so walls never fold across the asphalt while dragging
      const snapped = snapDraggedPoint(
        points,
        idx,
        { x: this.hit.x + this.dragOffset.x, z: this.hit.z + this.dragOffset.y },
        prev,
        this.track.width || TRACK_WIDTH,
      );
      if (Math.hypot(snapped.x - points[idx].x, snapped.z - points[idx].z) < 0.01) return;
      points[idx] = snapped;

      this.track.setControlPoints(points);
      this.syncHandlePositions();
      this.onChange?.();
    }
  };

  private onPointerUp = (event: PointerEvent) => {
    if (!this.dragging || !this.dragStart || event.pointerId !== this.dragPointer) return;
    const point = this.track.controlPoints[this.dragging.userData.index];
    const moved = point.x !== this.dragStart.x || point.z !== this.dragStart.z;
    this.clearDrag();
    if (!moved) return;
    // Final sanitize pass in case a sharp Catmull pinch slipped through
    const before = this.track.controlPoints;
    const cleaned = sanitizeControlPoints(before, this.track.width || TRACK_WIDTH);
    const changed = cleaned.some(
      (p, i) => Math.hypot(p.x - before[i].x, p.z - before[i].z) > 0.35,
    );
    if (changed) {
      this.track.setControlPoints(cleaned);
      this.syncHandlePositions();
      this.onSnap?.();
    }
    this.onChange?.();
  };

  private clearDrag() {
    if (this.dragPointer !== null && this.dom.hasPointerCapture(this.dragPointer)) {
      this.dom.releasePointerCapture(this.dragPointer);
    }
    this.dragging = null;
    this.dragStart = null;
    this.dragPointer = null;
    if (this.enabled) this.dom.style.cursor = "grab";
  }

  private syncHandlePositions() {
    for (const handle of this.handles) {
      const idx = handle.userData.index as number;
      const p = this.track.controlPoints[idx];
      if (p) handle.position.set(p.x, 2.4, p.z);
    }
    for (const ring of this.rings) {
      const idx = ring.userData.index as number;
      const p = this.track.controlPoints[idx];
      if (p) ring.position.set(p.x, 0.12, p.z);
    }
  }

  resetToDefault(points: ControlPoint[]) {
    const cleaned = sanitizeControlPoints(points, this.track.width || TRACK_WIDTH);
    this.track.setControlPoints(cleaned);
    this.rebuildHandles();
    this.onChange?.();
  }
}
