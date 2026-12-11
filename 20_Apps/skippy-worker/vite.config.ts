import { defineConfig } from "vite-plus";

export default defineConfig({
  build: {
    ssr: true,
    target: "node22",
    outDir: "dist",
    rollupOptions: {
      input: { main: "src/main.ts" },
      output: { entryFileNames: "[name].mjs" },
    },
  },
  // Bundle everything, workspace packages (TypeScript source) and npm packages alike, so `dist`
  // runs with plain `node`.
  ssr: { noExternal: true },
});
