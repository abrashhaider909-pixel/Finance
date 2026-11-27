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
    // Report dates/times are local; pin the zone so runs are repeatable.
    env: { TZ: "UTC" },
  },
});
