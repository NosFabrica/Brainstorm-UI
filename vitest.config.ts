import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";
import { fileURLToPath } from "url";
import { assistantInstructions } from "./client/src/lib/assistant/instructions/plugin";

const dir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react(), assistantInstructions()],
  resolve: {
    alias: {
      "@": path.resolve(dir, "client", "src"),
      "@assets": path.resolve(dir, "attached_assets"),
    },
  },
  test: {
    globals: false,
    setupFiles: ["./client/src/test/setup.ts"],
    // A `.ts` suite that needs a DOM says so: `// @vitest-environment jsdom`.
    projects: [
      {
        extends: true,
        test: { name: "node", environment: "node", include: ["client/src/**/*.test.ts", "scripts/**/*.test.mjs"] },
      },
      { extends: true, test: { name: "dom", environment: "jsdom", include: ["client/src/**/*.test.tsx"] } },
    ],
    // CSS is empty in tests, but the paper's own stylesheets: they are text the engine sends and inserts.
    css: { include: [/house\.css/, /frontPage\/layout\.css/, /frontPage\/skin\/look\.css/, /frontPage\/looks\//] },
    pool: "forks",
    // Node ≥25 enables Web Storage by default; its native localStorage global
    // shadows jsdom's (populateGlobal skips keys already on globalThis).
    // Turning it off restores real jsdom Storage, sessionStorage included.
    execArgv: ["--no-experimental-webstorage"],
  },
});
