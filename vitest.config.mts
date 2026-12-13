import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { include: ["test/**/*.test.ts"], fileParallelism: false, testTimeout: 20_000,
    env: { DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://localhost:5432/paidthread_test", PUBLIC_URL: "http://test.local", ZIINA_WEBHOOK_SECRET: "test-secret", ZIINA_REGISTER_WEBHOOK: "false", LLM_PROVIDER: "none", RECONCILE_AFTER_SECONDS: "0" },
  },
});
