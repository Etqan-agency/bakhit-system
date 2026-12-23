import { defineConfig } from "@playwright/test";
import { testEnv } from "./tests/env";

/** Runs the production build on its own port and database. `pnpm e2e` builds first. */
export default defineConfig({
  testDir: "e2e",
  workers: 2,
  fullyParallel: true,
  // One test counts the unowned leads, so the one that creates a lead waits for it. The manager hands out whatever
  // has no owner, so that comes after it. A new announcement waits for everyone, so it stays out of the way of the
  // screens. Two-step sign-in is made compulsory for the managers for a moment, so nobody else may be at work.
  projects: [
    { name: "screens", testIgnore: ["pipeline.spec.ts", "manager.spec.ts", "messages.spec.ts", "security.spec.ts"] },
    { name: "pipeline", testMatch: "pipeline.spec.ts", dependencies: ["screens"] },
    { name: "messages", testMatch: "messages.spec.ts", dependencies: ["screens"] },
    { name: "manager", testMatch: "manager.spec.ts", dependencies: ["pipeline"] },
    { name: "security", testMatch: "security.spec.ts", dependencies: ["messages", "manager"] },
  ],
  // The installed Chrome, so there is no separate browser to download.
  use: {
    channel: "chrome",
    baseURL: testEnv.APP_URL,
    locale: "ar-EG",
    actionTimeout: 5_000,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "tsx e2e/prepare.ts && next start -p 3101",
    url: `${testEnv.APP_URL}/login`,
    env: testEnv,
    reuseExistingServer: false,
  },
});
