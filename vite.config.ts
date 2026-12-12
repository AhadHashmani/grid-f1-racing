import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vite";

const checkout = createHash("sha256").update(import.meta.url).digest("hex").slice(0, 12);

export default defineConfig({
  // Keep optimizer directory renames out of synced project folders.
  cacheDir: join(tmpdir(), `grid-vite-${checkout}`),
  optimizeDeps: {
    // Prebundle lazy dependencies without downloading the physics runtime on the home screen.
    include: ["three", "three/addons/utils/BufferGeometryUtils.js", "jolt-physics/wasm"],
  },
});
