import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { collectSamples, summarize } from "./benchmark-summary.mjs";

const baseline = resolve(process.argv[2]);
const repetitions = Number(process.argv[3] ?? 3);
const sessions = Number(process.argv[4] ?? 100);
const records = Number(process.argv[5] ?? 100);

assert.ok(Number.isSafeInteger(repetitions) && repetitions >= 3 && repetitions <= 20);
const samples = { baseline: [], candidate: [] };

for (let i = 0; i < repetitions; i++) {
  const child = spawnSync(
    process.execPath,
    [
      "scripts/benchmark-collector.mjs",
      baseline,
      String(sessions),
      String(records),
      "src/collector/incremental-collector.mjs"
    ],
    {
      encoding: "utf8",
      timeout: 1200000,
      env: { ...process.env, COLLECTOR_BENCH_REVERSE: i % 2 ? "1" : "0" }
    }
  );

  assert.equal(child.status, 0, child.stderr || String(child.error));
  const result = JSON.parse(child.stdout);

  samples.baseline.push(result.baseline);
  samples.candidate.push(result.current);
}

const summary = summarize(collectSamples(samples.baseline, "phase"), collectSamples(samples.candidate, "phase"), [
  "durationMs",
  "heap",
  "rss",
  "bytesRead"
]);

console.log(
  JSON.stringify(
    {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      repetitions,
      sessions,
      records,
      samples,
      summary
    },
    null,
    2
  )
);
