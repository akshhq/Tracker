import { randomBytes } from "node:crypto";
import { defineConfig } from "@playwright/test";
const localKey = (process.env.TRACKER_TEST_KEY ??=
  randomBytes(32).toString("hex"));
export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  workers: 1,
  timeout: 40000,
  use: { baseURL: "http://127.0.0.1:5181/", trace: "retain-on-failure" },
  webServer: [
    {
      command: "npx tsx scripts/local.ts",
      port: 8788,
      env: { TEST_PORT: "8788", LOCAL_SYNC_TOKEN: localKey },
      timeout: 60000,
    },
    {
      command: "npx vite --mode e2e --host 127.0.0.1 --port 5181 --strictPort",
      url: "http://127.0.0.1:5181/",
      timeout: 60000,
    },
    {
      command: "npx vite preview --host 127.0.0.1 --port 5182 --strictPort",
      port: 5182,
      timeout: 60000,
    },
  ],
});
