import { defineConfig } from "@playwright/test";
const baseURL = "http://127.0.0.1:14398";
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  expect: { timeout: 15000 },
  use: { baseURL, viewport: { width: 1440, height: 960 } },
  webServer: {
    command: "node apps/api/server.ts",
    url: baseURL + "/api/suite",
    env: {
      PORT: "14398",
      MT_DB: ".measuretrue/e2e-" + Date.now() + ".db",
      MT_PROVIDER_ADAPTER: "",
      MT_PROVIDER_POOL: "",
      MT_AUT_URL: "",
    },
    reuseExistingServer: false,
  },
});
