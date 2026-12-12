import { defineConfig } from "vite-plus";

export default defineConfig({
  build: {
    ssr: true,
    target: "node22",
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: { cli: "src/cli.ts" },
      output: { entryFileNames: "[name].mjs" },
    },
  },
  // Bundle everything except TypeScript, whose API spawns its native compiler from its own package.
  ssr: { noExternal: true, external: ["typescript"] },
  test: { testTimeout: 60_000, hookTimeout: 60_000 },
});
