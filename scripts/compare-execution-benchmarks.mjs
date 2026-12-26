import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

function run(script, args, modulePath) {
  const child = spawnSync(process.execPath, ["--expose-gc", "scripts/" + script, ...args], {
    encoding: "utf8",
    timeout: 600000,
    env: { ...process.env, EXECUTION_BENCH_MODULE: modulePath ?? "" }
  });

  assert.equal(child.status, 0, child.stderr || String(child.error));

  return child.stdout.trim();
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);

  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function summarize(baseline, candidate, fields) {
  assert.equal(candidate.length, baseline.length);

  return baseline.map((row, index) => {
    const other = candidate[index];

    assert.equal(other.label, row.label);

    const metrics = Object.fromEntries(
      fields.map((field) => {
        const a = median(row.samples.map((sample) => sample[field]));
        const b = median(other.samples.map((sample) => sample[field]));

        assert.ok(Number.isFinite(a) && Number.isFinite(b), field);

        return [field, { baseline: a, candidate: b, changePercent: a > 0 ? ((b - a) / a) * 100 : null }];
      })
    );

    return { label: row.label, metrics };
  });
}

function collectSamples(runs, labelKey) {
  return runs[0].map((row, index) => ({
    label: row[labelKey],
    samples: runs.map((rows) => {
      assert.equal(rows.length, runs[0].length);
      assert.equal(rows[index][labelKey], row[labelKey]);

      return rows[index];
    })
  }));
}

function compareExecution(baseline, script, modulePath, args, repetitions) {
  const samples = { baseline: [], candidate: [] };

  for (let i = 0; i < repetitions; i++) {
    const order = i % 2 ? ["candidate", "baseline"] : ["baseline", "candidate"];

    for (const label of order) {
      const module = label === "baseline" ? resolve(baseline, modulePath) : undefined;
      const rows = run(script, args, module).split("\n").map(JSON.parse);

      samples[label].push(rows);
    }
  }

  const fields = script === "benchmark-execution.mjs" ? ["elapsedMs", "heapDelta", "rssDelta"] : ["elapsedMs", "heapDelta"];

  for (let i = 0; i < repetitions; i++) {
    const deterministic = ({ label, events, bytes, total }) => ({ label, events, bytes, total });

    assert.deepEqual(samples.candidate[i].map(deterministic), samples.baseline[i].map(deterministic));
  }

  return { script, args, samples, summary: summarize(collectSamples(samples.baseline, "label"), collectSamples(samples.candidate, "label"), fields) };
}

const baseline = resolve(process.argv[2]);
const repetitions = Number(process.argv[3] ?? 3);
const count = Number(process.argv[4] ?? 10000);

assert.ok(Number.isSafeInteger(repetitions) && repetitions >= 3 && repetitions <= 20);
assert.ok(Number.isSafeInteger(count) && count >= 100 && count <= 50000 && count % 100 === 0);

const results = [
  compareExecution(baseline, "benchmark-execution.mjs", "src/collector/execution-reader.mjs", [String(count)], repetitions),
  compareExecution(baseline, "benchmark-execution-service.mjs", "src/server/execution-service.mjs", [String(count)], repetitions),
  compareExecution(baseline, "benchmark-execution-service.mjs", "src/server/execution-service.mjs", [String(count), "--turn"], repetitions)
];

console.log(JSON.stringify({ node: process.version, platform: process.platform, arch: process.arch, repetitions, results }, null, 2));
