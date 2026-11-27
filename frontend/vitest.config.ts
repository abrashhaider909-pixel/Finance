import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Test-only config. The production build still uses vite.config.ts.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["./src/__tests__/setup.ts"],
    testTimeout: 30000,
    pool: "threads",
    // Reuse each worker's jsdom + module cache across files (setup is the biggest fixed cost).
    // State is reset after every test in setup.ts.
    isolate: false,
    // Report dates/times are local; pin the zone so runs are repeatable.
    env: { TZ: "UTC" },
  },
});
