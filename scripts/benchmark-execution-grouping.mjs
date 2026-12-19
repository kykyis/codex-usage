import { performance } from "node:perf_hooks";
import { groupExecution } from "../src/collector/execution-grouping.mjs";

for (const size of [1000, 10000, 50000]) {
  const events = [];
  const ts = (n) => new Date(n).toISOString();

  for (let i = 0; i < Math.floor(size / 3); i++) {
    const n = i * 1000,
      id = String(i * 3 + 1),
      callId = "c" + id;

    events.push({ id, threadId: "root", kind: "call", toolName: "exec", callId, timestamp: ts(n) });
    events.push({
      id: String(i * 3 + 2),
      threadId: "root",
      kind: "shell",
      itemId: "exec-" + id,
      startedAt: n + 10,
      completedAt: n + 30,
      timestamp: ts(n + 30)
    });
    events.push({
      id: String(i * 3 + 3),
      threadId: "root",
      kind: "call_output",
      callId,
      timestamp: ts(n + 50),
      cellHeader: { state: "completed", cellId: null }
    });
  }

  const start = performance.now();
  const result = groupExecution(events);
  const cold = performance.now() - start;
  const append = [
    ...events,
    { id: String(events.length + 1), threadId: "root", kind: "shell", startedAt: 1, completedAt: events.length * 1000 }
  ];
  const next = performance.now();
  const updated = groupExecution(append);

  console.log(
    JSON.stringify({
      events: events.length,
      groups: result.groups.length,
      relations: result.relations.size,
      coldMs: cold,
      appendRebuildMs: performance.now() - next,
      appendRelation: updated.relations.get(String(events.length + 1))
    })
  );
}
