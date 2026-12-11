import { defineConfig } from "vite-plus";

const generated = [
  "**/.aspire/**",
  "**/.output/**",
  "**/routeTree.gen.ts",
  "**/playwright-report/**",
  "**/test-results/**",
  // Written by drizzle-kit; kept as generated.
  "**/drizzle/**",
];

// Files that were here before the scaffold and that it does not own.
const unmanaged = ["cabinet/**", ".agents/**", ".claude/**", "skills-lock.json", "techstack.md"];

export default defineConfig({
  fmt: {
    ignorePatterns: [...generated, ...unmanaged],
  },
  lint: {
    ignorePatterns: [...generated, ...unmanaged],
    options: { typeAware: true, typeCheck: true },
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
    },
  },
  run: {
    cache: true,
  },
  staged: { "*": "vp check --fix" },
});
