import initializeJolt from "jolt-physics/wasm";
import joltWasm from "jolt-physics/jolt-physics.wasm.wasm?url";
import { JoltDebris } from "./JoltDebris";

export async function loadJoltDebris() {
  const api = await initializeJolt({ locateFile: () => joltWasm });
  return new JoltDebris(api);
}
