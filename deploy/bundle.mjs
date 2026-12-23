/** The worker and the scripts, each as one file, so the image needs neither tsx nor the development packages. */
import { build } from "esbuild";

await build({
  entryPoints: {
    worker: "worker/index.ts",
    migrate: "scripts/migrate.ts",
    setup: "scripts/setup.ts",
    unlock: "scripts/unlock.ts",
  },
  outdir: "dist",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  // Optional, and not installed
  external: ["pg-native"],
  // Some packages are still CommonJS and call require().
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
  sourcemap: "inline",
  sourcesContent: false,
  logLevel: "warning",
});
