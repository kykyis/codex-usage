import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, appendFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const line = (x) => JSON.stringify(x) + "\n";
const token = (n, timestamp) =>
  line({
    type: "event_msg",
    timestamp,
    payload: {
      type: "token_count",
      info: {
        total_token_usage: {
          input_tokens: n * 10,
          cached_input_tokens: n * 2,
          output_tokens: n * 3,
          reasoning_output_tokens: n
        }
      }
    }
  });
const timestamp = "2026-12-09T12:00:00Z";

if (process.argv[2] === "--worker") {
  const [, , , module, home] = process.argv;
  const { createIncrementalCollector } = await import(pathToFileURL(module).href);
  const collector = createIncrementalCollector(home);
  const samples = [];

  for (const phase of ["cold", "warm", "warm", "warm", "append", "reload"]) {
    if (phase === "append") {
      await appendFile(join(home, "sessions", "rollout-0.jsonl"), token(100000, timestamp));
    }

    global.gc?.();
    const cpu = process.cpuUsage();
    const snapshot = await (phase === "reload" ? collector.fullReload() : collector.collect());

    const cpuUsed = process.cpuUsage(cpu);

    global.gc?.();
    samples.push({
      phase,
      cpuMicros: cpuUsed.user + cpuUsed.system,
      ...collector.diagnostics().lastScan,
      events: snapshot.events.length,
      tokens: snapshot.events.reduce((sum, e) => sum + e.tokens.total, 0),
      heap: process.memoryUsage().heapUsed,
      rss: process.memoryUsage().rss
    });
  }

  console.log(JSON.stringify(samples));
} else {
  const baseline = resolve(process.argv[2], process.argv[5] ?? "src/server/usage-pipeline.mjs");
  const current = resolve("src/collector/incremental-collector.mjs");
  const sessions = Number(process.argv[3] ?? 100);
  const records = Number(process.argv[4] ?? 100);

  assert.ok(Number.isInteger(sessions) && sessions > 0 && sessions <= 5000);
  assert.ok(Number.isInteger(records) && records > 0 && records <= 200);
  const root = await mkdtemp(join(tmpdir(), "usage-bench-"));

  try {
    const results = [];

    const modules = [
      ["baseline", baseline],
      ["current", current]
    ];

    if (process.env.COLLECTOR_BENCH_REVERSE === "1") {
      modules.reverse();
    }

    for (const [label, module] of modules) {
      const home = join(root, label);

      await mkdir(join(home, "sessions"), { recursive: true });

      for (let i = 0; i < sessions; i++) {
        const meta = line({ type: "session_meta", payload: { id: String(i), cwd: "/p", source: "cli" } });
        const content = meta + Array.from({ length: records }, (_, j) => token(j + 1, timestamp)).join("");

        await writeFile(join(home, "sessions", "rollout-" + i + ".jsonl"), content);
      }

      const child = spawnSync(process.execPath, ["--expose-gc", process.argv[1], "--worker", module, home], {
        encoding: "utf8",
        timeout: 600000
      });

      assert.equal(child.status, 0, child.stderr || String(child.error));
      results.push({ label, samples: JSON.parse(child.stdout) });
    }

    const a = results.find((result) => result.label === "baseline").samples;
    const b = results.find((result) => result.label === "current").samples;
    const deterministic = ({ durationMs, cpuMicros, heap, rss, ...rest }) => rest;

    assert.deepEqual(b.map(deterministic), a.map(deterministic));
    console.log(JSON.stringify({ sessions, records, baseline: a, current: b }, null, 2));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
