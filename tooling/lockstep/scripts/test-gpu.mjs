// Runs the verify tests on the real GPU (headless Chromium), which the default test run skips.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const vitest = join(dirname(createRequire(import.meta.url).resolve("vitest/package.json")), "vitest.mjs");
const r = spawnSync(process.execPath, [vitest, "run", "test/verify.test.ts"], {
  stdio: "inherit",
  env: { ...process.env, LOCKSTEP_GPU: "1" },
});
process.exit(r.status ?? 1);
