import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // Live tests need the network; they run with `npm run test:live` (REQ-CI-003).
    exclude: ["src/**/*.live.test.ts", "node_modules/**"],
    // The stdio tests build and start the real server, which takes a few seconds.
    testTimeout: 20_000,
  },
});
