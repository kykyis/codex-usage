import { mkdtemp, writeFile, appendFile, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
const modulePath = process.env.EXECUTION_BENCH_MODULE;
const { readExecutionSession } = await import(
  modulePath ? pathToFileURL(resolve(modulePath)).href : "../src/collector/execution-reader.mjs"
);

const id = "benchmark";
const count = Number(process.argv[2] ?? 10000);

if (!Number.isSafeInteger(count) || count < 1 || count > 100000) {
  throw new Error("Invalid record count");
}

const root = await realpath(await mkdtemp(join(tmpdir(), "execution-bench-")));
const path = join(root, "rollout-benchmark.jsonl");
const line = (i) =>
  JSON.stringify({
    type: "response_item",
    timestamp: new Date(1760000000000 + i).toISOString(),
    payload: { type: "custom_tool_call_output", call_id: String(i), output: "x".repeat(1024) }
  }) + "\n";

try {
  await writeFile(
    path,
    JSON.stringify({ type: "session_meta", payload: { id } }) +
      "\n" +
      Array.from({ length: count }, (_, i) => line(i)).join("")
  );
  async function measure(label, previous) {
    global.gc?.();
    const before = process.memoryUsage();
    const cpu = process.cpuUsage();
    const start = performance.now();
    let bytes = 0;
    const result = await readExecutionSession({ root, path }, id, previous, { onBytes: (n) => (bytes += n) });
    const elapsedMs = performance.now() - start;
    const cpuUsed = process.cpuUsage(cpu);
    const after = process.memoryUsage();

    global.gc?.();
    const retained = process.memoryUsage();

    console.log(
      JSON.stringify({
        label,
        events: result.events.length,
        bytes,
        elapsedMs,
        cpu: cpuUsed,
        cpuMicros: cpuUsed.user + cpuUsed.system,
        retainedHeap: retained.heapUsed,
        heapDelta: after.heapUsed - before.heapUsed,
        rssDelta: after.rss - before.rss
      })
    );

    return result;
  }
  const initial = await measure("cold");

  await appendFile(path, line(count));
  await measure("append", initial);
} finally {
  await rm(root, { recursive: true, force: true });
}
