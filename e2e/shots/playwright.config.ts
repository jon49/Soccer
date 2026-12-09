import { defineConfig } from "@playwright/test";
import base from "../../playwright.config.js";

// Screenshots for the front page (src/index.html); run them with
// tasks/front-page-shots.sh. Separate from the end-to-end suite
// (`*.shots.ts`, not `*.spec.ts`), with the same servers.
export default defineConfig({
  ...base,
  testDir: ".",
  testMatch: "*.shots.ts",
  webServer: [base.webServer ?? []]
    .flat()
    .map((x) => ({ ...x, cwd: new URL("../..", import.meta.url).pathname })),
});
