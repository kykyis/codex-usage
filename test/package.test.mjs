import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
test(
  "generated marketplace package runs actual analytics server",
  { skip: process.env.TEST_RELEASE_PACKAGE !== "1" },
  () => {
    const cwd = fileURLToPath(new URL("..", import.meta.url));

    for (const script of ["scripts/package.mjs", "scripts/smoke-package.mjs"]) {
      const child = spawnSync(process.execPath, [script], { cwd, encoding: "utf8", timeout: 30000 });

      assert.equal(child.status, 0, child.stderr + "\n" + child.stdout);
    }
  }
);
