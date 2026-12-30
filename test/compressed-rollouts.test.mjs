import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { collectUsage } from "../src/collector/usage-pipeline.mjs";
import { queryUsage } from "../src/server/usage-query.mjs";
const now = Date.parse("2026-12-09T12:00:00Z");

function log(id, n, source = "cli", model = "sol") {
  return (
    [
      { type: "session_meta", payload: { id, cwd: "/p", source } },
      { type: "turn_context", payload: { model } },
      {
        type: "event_msg",
        timestamp: new Date(now - 1000).toISOString(),
        payload: {
          type: "token_count",
          info: {
            total_token_usage: { input_tokens: n, cached_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0 }
          }
        }
      }
    ]
      .map(JSON.stringify)
      .join("\n") + "\n"
  );
}
test("compressed active and archived rollouts preserve usage, deduplicate and disappear on deletion", async () => {
  const home = await mkdtemp(join(tmpdir(), "usage-zstd-"));

  try {
    const active = join(home, "sessions"),
      archive = join(home, "archived_sessions");

    await mkdir(active);
    await mkdir(archive);
    const root = log("a", 100),
      child = log("b", 20, { subagent: { thread_spawn: { parent_thread_id: "a", agent_role: "explorer" } } }, "luna");
    const a = join(active, "rollout-a.jsonl"),
      b = join(active, "rollout-b.jsonl.zst"),
      az = join(archive, "rollout-a.jsonl.zst"),
      bz = join(archive, "rollout-b.jsonl.zst");

    await writeFile(a, root);
    await writeFile(b, zstdCompressSync(child));
    const query = async (scope = "Global") =>
      queryUsage(await collectUsage(home), { scope, period: "All time", activeId: "a" }, now);

    assert.equal((await query()).total.total, 120);
    await writeFile(az, zstdCompressSync(root));
    await writeFile(bz, zstdCompressSync(child));
    assert.equal((await query()).total.total, 120);
    await rm(a);
    await rm(b);
    const result = await query("Session");

    assert.equal(result.total.total, 120);
    assert.equal(result.agents.find((x) => x.name === "explorer").tokens.total, 20);
    assert.equal(result.models.find((x) => x.name === "luna").tokens.total, 20);
    await writeFile(join(archive, "rollout-bad.jsonl.zst"), Buffer.from("not zstd"));
    const damaged = await query();

    assert.equal(damaged.total.total, 120);
    assert.equal(damaged.coverage.readFailures, 1);
    await rm(bz);
    assert.equal((await query()).total.total, 100);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
