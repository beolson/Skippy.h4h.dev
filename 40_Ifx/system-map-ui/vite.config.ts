import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [tailwindcss(), viteReact()],
  // Relative asset URLs, so the CLI can serve the build from any folder.
  base: "./",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // One bundle is fine: the CLI serves it from this machine, so its size costs nothing.
    chunkSizeWarningLimit: 2000,
    rolldownOptions: {
      onwarn(warning, warn) {
        // React Compiler's runtime starts with "use no memo", which bundling drops harmlessly.
        if (warning.code === "MODULE_LEVEL_DIRECTIVE") return;
        warn(warning);
      },
    },
  },
  // libavoid-js finds its .wasm next to its own module; pre-bundling would move the module.
  optimizeDeps: { exclude: ["libavoid-js"] },
  // In development, `system-map serve` supplies the data.
  server: { proxy: { "/api": "http://127.0.0.1:4310" } },
});
