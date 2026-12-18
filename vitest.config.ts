import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // The stdio test builds and starts the real server, which takes a few seconds.
    testTimeout: 20_000,
  },
});
