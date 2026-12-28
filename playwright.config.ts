import { defineConfig } from "@playwright/test";
const baseURL = "http://127.0.0.1:4199";
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  use: { baseURL, viewport: { width: 1440, height: 960 } },
  webServer: {
    command: "node apps/api/server.ts",
    url: baseURL + "/api/suite",
    env: {
      PORT: "4199",
      MT_DB: ".measuretrue/e2e-" + Date.now() + ".db",
      MT_PROVIDER_ADAPTER: "",
      MT_PROVIDER_POOL: "",
    },
    reuseExistingServer: false,
  },
});
