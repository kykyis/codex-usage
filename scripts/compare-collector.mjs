import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, appendFile, rename, rm } from "node:fs/promises";
import { zstdCompressSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createIncrementalCollector } from "../src/collector/incremental-collector.mjs";
import { scopes, periods } from "../src/shared/usage-config.mjs";
import { queryUsage } from "../src/server/usage-query.mjs";

const immediate = process.argv.includes("--refactor");
const baselinePath = immediate ? "src/collector/incremental-collector.mjs" : "src/server/usage-pipeline.mjs";
const baseline = await import(pathToFileURL(resolve(process.argv[2], baselinePath)).href);
const baselineQuery = immediate
  ? (await import(pathToFileURL(resolve(process.argv[2], "src/server/usage-query.mjs")).href)).queryUsage
  : baseline.queryUsage;
const home = await mkdtemp(join(tmpdir(), "collector-differential-"));
const line = (value) => JSON.stringify(value) + "\n";
const meta = line({ type: "session_meta", payload: { id: "a", source: "cli" } });
const token = (n) =>
  line({
    type: "event_msg",
    timestamp: "2026-12-09T12:00:00Z",
    payload: {
      type: "token_count",
      info: {
        total_token_usage: {
          input_tokens: n,
          cached_input_tokens: 0,
          output_tokens: 0,
          reasoning_output_tokens: 0
        }
      }
    }
  });

try {
  await mkdir(join(home, "sessions"));
  await mkdir(join(home, "archived_sessions"));
  const file = join(home, "sessions", "rollout-a.jsonl");
  const archive = join(home, "archived_sessions", "rollout-a.jsonl");
  const old = baseline.createIncrementalCollector(home);
  const current = createIncrementalCollector(home);
  const now = Date.parse("2026-12-10");

  async function compare(label, reload = false) {
    const a = await (reload ? old.fullReload() : old.collect());
    const b = await (reload ? current.fullReload() : current.collect());

    assert.deepEqual(b, a, label);

    for (const scope of scopes) {
      for (const period of periods) {
        const args = { scope, period: period.label, activeId: "a" };
        const result = queryUsage(b, args, now);

        if (immediate) {
          assert.deepEqual(result, baselineQuery(a, args, now), label);
          continue;
        }

        const legacy = result.buckets
          ? {
              ...result,
              buckets: result.buckets.map(({ agents, models, ...bucket }) => {
                for (const distribution of [agents, models]) {
                  assert.equal(
                    distribution.reduce((sum, [, n]) => sum + n, 0),
                    bucket.tokens.total
                  );
                }

                return bucket;
              })
            }
          : result;
        const expected = baselineQuery(a, args, now);

        if (legacy.buckets) {
          const { buckets, ...rest } = legacy;
          const { buckets: oldBuckets, ...oldRest } = expected;

          assert.deepEqual(rest, oldRest);

          for (const key of ["input", "cached", "output", "reasoning", "total"]) {
            assert.equal(
              buckets.reduce((n, b) => n + b.tokens[key], 0),
              oldBuckets.reduce((n, b) => n + b.tokens[key], 0)
            );
          }
        } else {
          assert.deepEqual(legacy, expected);
        }
      }
    }

    assert.deepEqual(current.metrics, old.metrics, label);
    console.log(
      JSON.stringify({ label, baseline: old.diagnostics().lastScan, current: current.diagnostics().lastScan })
    );
  }

  await writeFile(file, meta + token(10));
  await compare("cold");
  await compare("warm");
  await appendFile(file, token(20).slice(0, -1));
  await compare("partial");
  await appendFile(file, "\n");
  await compare("append");
  await rename(file, archive);
  await compare("archive");
  await writeFile(archive, meta + token(5));
  await compare("rewrite");
  await compare("reload", true);
  await rm(archive);
  await compare("delete");

  const root = meta + token(100);
  const child =
    line({
      type: "session_meta",
      payload: {
        id: "b",
        cwd: "/p",
        source: {
          subagent: {
            thread_spawn: {
              parent_thread_id: "a",
              agent_role: "explorer"
            }
          }
        }
      }
    }) +
    line({ type: "turn_context", payload: { model: "luna" } }) +
    token(20);

  await writeFile(file, root);
  await writeFile(join(home, "sessions", "rollout-b.jsonl.zst"), zstdCompressSync(child));
  await compare("compressed-subagent");
  await writeFile(join(home, "archived_sessions", "rollout-a.jsonl.zst"), zstdCompressSync(root));
  await compare("duplicate");
  await writeFile(join(home, "archived_sessions", "rollout-bad.jsonl.zst"), "invalid archive");
  await appendFile(file, "{invalid json}\n");
  await compare("damaged-records");
  await writeFile(file, meta + token(7));
  await compare("truncate");
} finally {
  await rm(home, { recursive: true, force: true });
}
