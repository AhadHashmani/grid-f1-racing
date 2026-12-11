import type { PerspectiveCamera, WebGLRenderer } from "three";

type EffectHandle = {
  readonly exists: boolean;
  stop(): void;
  setAllColor(r: number, g: number, b: number, a: number): void;
  setRotation(x: number, y: number, z: number): void;
  setScale(x: number, y: number, z: number): void;
  setSpeed(speed: number): void;
};

type Context = {
  init(gl: WebGL2RenderingContext | WebGLRenderingContext): void;
  loadEffect(url: string, scale: number, ready: () => void, fail: (reason: string) => void): object;
  play(effect: object, x: number, y: number, z: number): EffectHandle | null;
  setProjectionMatrix(elements: number[]): void;
  setCameraMatrix(elements: number[]): void;
  update(frames: number): void;
  draw(): void;
  stopAll(): void;
};

type Runtime = {
  initRuntime(wasm: string, ready: () => void, fail: () => void): void;
  createContext(): Context;
};

export class EffekseerImpact {
  private active: EffectHandle | null = null;
  private age = 0;
  bursts = 0;
  readonly context: Context;
  readonly effect: object;

  constructor(context: Context, effect: object) {
    this.context = context;
    this.effect = effect;
  }

  burst(x: number, y: number, z: number, nx: number, nz: number, strength: number) {
    this.active?.stop();
    this.active = this.context.play(this.effect, x - nx * 0.2, y, z - nz * 0.2);
    this.age = 0;
    if (this.active) this.bursts += 1;
    this.active?.setSpeed(2.8);
    this.active?.setRotation(0, Math.atan2(nx, nz), 0);
    this.active?.setScale(0.55 + strength * 0.38, 0.5 + strength * 0.23, 0.55);
    this.active?.setAllColor(255, 151, 65, 190);
  }

  draw(renderer: WebGLRenderer, camera: PerspectiveCamera, dt: number) {
    if (!this.active?.exists) return;
    this.age += dt;
    if (this.age >= 0.28) {
      this.clear();
      return;
    }
    this.active.setAllColor(255, 151, 65, Math.round(190 * (1 - this.age / 0.28)));
    this.context.update(dt * 60);
    this.context.setCameraMatrix(camera.matrixWorldInverse.elements);
    this.context.setProjectionMatrix(camera.projectionMatrix.elements);
    this.context.draw();
    renderer.resetState();
  }

  clear() {
    this.context.stopAll();
    this.active = null;
  }
}

export async function loadEffekseerImpact(renderer: WebGLRenderer) {
  const base = new URL(`${import.meta.env.BASE_URL}vendor/effekseer/`, document.baseURI);
  const runtime = await new Promise<Runtime>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = new URL("effekseer.min.js", base).href;
    script.onload = () => {
      const api = (window as Window & { effekseer?: Runtime }).effekseer;
      if (api) resolve(api);
      else reject(new Error("Effekseer did not expose its WebGL runtime"));
    };
    script.onerror = () => reject(new Error("Effekseer script request failed"));
    document.head.append(script);
  });
  await new Promise<void>((resolve, reject) => {
    runtime.initRuntime(new URL("effekseer.wasm", base).href, resolve, () => reject(new Error("Effekseer WASM failed")));
  });
  const context = runtime.createContext();
  context.init(renderer.getContext());
  const effect = await new Promise<object>((resolve, reject) => {
    const loaded = context.loadEffect(new URL("impact-ring.efk", base).href, 0.9,
      () => resolve(loaded), (reason) => reject(new Error(reason)));
  });
  renderer.resetState();
  return new EffekseerImpact(context, effect);
}
