import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    // Database integration runs share one PostgreSQL instance and global
    // concurrency slots, so files must not race each other there.
    fileParallelism: !process.env.TEST_DATABASE_URL,
  },
});
