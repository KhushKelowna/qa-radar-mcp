import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.live.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // One server, sequential calls: be gentle with the live radar and GitHub's rate limit.
    fileParallelism: false,
  },
});
