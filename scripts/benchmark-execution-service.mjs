import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, appendFile, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
const modulePath = process.env.EXECUTION_BENCH_MODULE;
const { createExecutionService } = await import(
  modulePath ? pathToFileURL(resolve(modulePath)).href : "../src/server/execution-service.mjs"
);
const home = await realpath(await mkdtemp(join(tmpdir(), "execution-service-bench-")));
const id = "00000000-0000-0000-0000-000000000001";
const count = Number(process.argv[2] ?? 50000);
const byTurn = process.argv.includes("--turn");
const view = byTurn ? { view: "turn" } : {};
const service = createExecutionService({ home });
const line = (i) =>
  JSON.stringify({
    type: "response_item",
    timestamp: new Date(1760000000000 + i).toISOString(),
    payload: {
      type: "custom_tool_call_output",
      call_id: String(i),
      output: "x".repeat(1024),
      ...(byTurn ? { internal_chat_message_metadata_passthrough: { turn_id: "t" + Math.floor(i / 100) } } : {})
    }
  }) + "\n";

try {
  const dir = join(home, "sessions");

  await mkdir(dir);
  const path = join(dir, "rollout-" + id + ".jsonl");

  await writeFile(
    path,
    JSON.stringify({ type: "session_meta", payload: { id } }) +
      "\n" +
      Array.from(
        { length: count },
        (_, i) =>
          (byTurn && i % 100 === 0
            ? JSON.stringify({
                type: "event_msg",
                timestamp: new Date(1760000000000 + i).toISOString(),
                payload: { type: "task_started", turn_id: "t" + Math.floor(i / 100) }
              }) + "\n"
            : "") + line(i)
      ).join("")
  );

  for (let i = 2; i <= 100; i++) {
    const other = "00000000-0000-0000-0000-" + String(i).padStart(12, "0");

    await writeFile(
      join(dir, "rollout-" + other + ".jsonl"),
      JSON.stringify({ type: "session_meta", payload: { id: other } }) + "\n"
    );
  }

  async function measure(label, kind, args = {}) {
    global.gc?.();
    const before = process.memoryUsage();
    const cpu = process.cpuUsage();
    const start = performance.now();
    const result = await service.read(kind, kind === "events" ? { ...view, ...args } : args, id);
    const elapsedMs = performance.now() - start;

    const cpuUsed = process.cpuUsage(cpu);
    const after = process.memoryUsage();

    global.gc?.();
    const retained = process.memoryUsage();

    assert.equal(result.available, true);
    console.log(
      JSON.stringify({
        label,
        elapsedMs,
        heapDelta: after.heapUsed - before.heapUsed,
        rssDelta: after.rss - before.rss,
        retainedHeap: retained.heapUsed,
        cpuMicros: cpuUsed.user + cpuUsed.system,
        total: result.total,
        responseBytes: Buffer.byteLength(JSON.stringify(result))
      })
    );

    return result;
  }
  await measure("agents", "agents");
  const cold = await measure("cold page", "events");

  assert.equal(cold.total, byTurn ? Math.ceil(count / 100) : count);
  await measure("unchanged page", "events");
  await appendFile(
    path,
    (byTurn
      ? JSON.stringify({
          type: "event_msg",
          timestamp: new Date(1760000000000 + count).toISOString(),
          payload: { type: "task_started", turn_id: "t" + Math.floor(count / 100) }
        }) + "\n"
      : "") + line(count)
  );
  const updated = await measure("append page", "events");

  assert.equal(updated.total, byTurn ? Math.ceil((count + 1) / 100) : count + 1);
  const leaf = byTurn
    ? await measure("turn children", "events", { parentId: updated.events.at(-1).id, generation: updated.generation })
    : updated;

  await measure("detail", "detail", { eventId: leaf.events.at(-1).id, generation: updated.generation });
  await measure("older page", "events", { before: updated.nextBefore, generation: updated.generation });
} finally {
  service.dispose();
  await rm(home, { recursive: true, force: true });
}
