import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, appendFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createIncrementalCollector } from "../src/collector/incremental-collector.mjs";
test("diagnostics distinguish hits, appends and forced full reload", async () => {
  const home = await mkdtemp(join(tmpdir(), "usage-debug-"));

  try {
    await mkdir(join(home, "sessions"));
    const file = join(home, "sessions", "rollout-test.jsonl");

    await writeFile(file, JSON.stringify({ type: "session_meta", payload: { id: "a" } }) + "\n");
    const c = createIncrementalCollector(home);

    await c.collect();
    assert.equal(c.diagnostics().lastScan.fullReads, 1);
    assert.ok(c.diagnostics().lastScan.bytesRead > 0);
    await c.collect();
    assert.equal(c.diagnostics().lastScan.hits, 1);
    assert.equal(c.diagnostics().lastScan.bytesRead, 0);
    await appendFile(file, "{}\n");
    await c.collect();
    assert.equal(c.diagnostics().lastScan.appendReads, 1);
    await c.fullReload();
    assert.equal(c.diagnostics().lastScan.fullReads, 1);
    assert.equal(c.diagnostics().cachedFiles, 1);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
