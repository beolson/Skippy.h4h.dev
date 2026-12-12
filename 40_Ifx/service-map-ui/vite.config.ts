import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [viteReact()],
  // Relative asset URLs, so the CLI can serve the build from any folder.
  base: "./",
  build: { outDir: "dist", emptyOutDir: true },
  // In development, `service-map serve` supplies the data.
  server: { proxy: { "/api": "http://127.0.0.1:4310" } },
});
