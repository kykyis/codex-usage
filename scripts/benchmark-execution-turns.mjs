import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { groupExecution } from "../src/collector/execution-grouping.mjs";
import { projectTurns } from "../src/collector/execution-turn-projection.mjs";

for (const size of [1000, 10000, 50000]) {
  const events = [],
    boundaries = [];
  const ts = (n) => new Date(n).toISOString();
  let ordinal = 0;

  for (let i = 0; i < Math.floor(size / 3); i++) {
    const n = i * 1000,
      turnId = "t" + Math.floor(i / 10),
      callId = "c" + i;

    if (i % 10 === 0) {
      boundaries.push({ id: String(++ordinal), threadId: "root", turnId, type: "task_started", timestamp: ts(n) });
    }

    const base = { threadId: "root", turnId };

    events.push({ ...base, id: String(++ordinal), kind: "call", toolName: "exec", callId, timestamp: ts(n) });
    events.push({
      ...base,
      id: String(++ordinal),
      kind: "shell",
      itemId: "exec-" + i,
      startedAt: n + 10,
      completedAt: n + 30,
      timestamp: ts(n + 30)
    });
    events.push({
      ...base,
      id: String(++ordinal),
      kind: "call_output",
      callId,
      timestamp: ts(n + 50),
      cellHeader: { state: "completed", cellId: null }
    });

    if (i % 10 === 9) {
      boundaries.push({ ...base, id: String(++ordinal), type: "task_complete", timestamp: ts(n + 60) });
    }
  }

  function measure(label, items, markers) {
    global.gc?.();
    const heap = process.memoryUsage().heapUsed,
      start = performance.now();
    const grouped = groupExecution(items);
    const groupedMs = performance.now() - start;
    const projection = projectTurns(items, markers, grouped.relations);
    const totalMs = performance.now() - start;
    const placed =
      projection.roots.filter((e) => e.kind !== "turn").length +
      [...projection.children.values()].reduce((n, list) => n + list.length, 0);

    assert.equal(placed, items.length);
    console.log(
      JSON.stringify({
        label,
        events: items.length,
        turns: projection.turns.size,
        groupedMs,
        turnProjectionMs: totalMs - groupedMs,
        totalMs,
        heapDelta: process.memoryUsage().heapUsed - heap
      })
    );
  }
  measure("cold", events, boundaries);
  measure(
    "append rebuild",
    [
      ...events,
      {
        id: String(++ordinal),
        threadId: "root",
        turnId: events.at(-1).turnId,
        kind: "shell",
        timestamp: ts(size * 1000)
      }
    ],
    boundaries
  );
}
