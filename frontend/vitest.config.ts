import { configDefaults, defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Test files that mock AuthContext or supabaseClient their own way. They need a fresh
// module cache each, or a page cached by one file keeps another file's mocks and the
// result depends on file order.
const OWN_AUTH_MOCKS = ["src/__tests__/{account,auth,mfa,session,organizations,cloudVault,billing}/**/*.test.{ts,tsx}"];

// Test-only config. The production build still uses vite.config.ts.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: ["./src/__tests__/setup.ts"],
    testTimeout: 30000,
    pool: "threads",
    // Report dates/times are local; pin the zone so runs are repeatable.
    env: { TZ: "UTC" },
    projects: [
      {
        extends: true,
        test: {
          name: "calculators",
          include: ["src/**/*.test.{ts,tsx}"],
          exclude: [...configDefaults.exclude, ...OWN_AUTH_MOCKS],
          // Reuse each worker's jsdom + module cache across files (setup is the biggest fixed cost).
          // State is reset after every test in setup.ts.
          isolate: false,
        },
      },
      {
        extends: true,
        test: { name: "auth", include: OWN_AUTH_MOCKS, isolate: true },
      },
    ],
  },
});
