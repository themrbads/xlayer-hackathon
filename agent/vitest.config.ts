import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: ["./test/global-setup.ts"],
    fileParallelism: false, // one chain, one deployer: keep transactions in order
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
