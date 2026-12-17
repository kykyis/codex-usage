import test from "node:test";
import assert from "node:assert/strict";
import { extractSessionMetadata, reconcileSessions } from "../src/collector/session-metadata.mjs";
import { applyAgentFallback } from "../src/collector/usage-pipeline.mjs";
import { queryUsage } from "../src/server/usage-query.mjs";
test("fallback uses merged subagent evidence without changing usage or models", () => {
  const stream = (id, source, role) => ({
    metadata: extractSessionMetadata({ id, source, agent_role: role }),
    gaps: 0,
    events: [
      {
        sessionId: id,
        timestamp: 1,
        model: "astra",
        tokens: { input: 10, cached: 0, output: 0, reasoning: 0, total: 10 }
      }
    ]
  });
  const snapshot = reconcileSessions([
    stream("a", "cli"),
    stream("b", { subagent: { thread_spawn: { parent_thread_id: "a" } } }),
    stream("c", { subagent: {} }),
    stream("c", undefined, "explorer"),
    stream("d", undefined),
    stream("e", "cli"),
    stream("f", { subagent: {} }),
    stream("g", undefined)
  ]);
  const before = queryUsage(snapshot, { scope: "Global", period: "All time" }, 2);
  const parents = new Map(snapshot.edges.map((e) => [e.childId, e.parentId]));

  parents.set("e", "a");
  parents.set("g", "a");
  applyAgentFallback(snapshot, parents);
  const after = queryUsage(snapshot, { scope: "Global", period: "All time" }, 2);

  assert.deepEqual(after.total, before.total);
  assert.deepEqual(after.models, before.models);
  assert.equal(snapshot.coverage.conflicts, 0);
  const roles = Object.fromEntries(snapshot.events.map((e) => [e.sessionId, e.role]));

  assert.deepEqual(roles, {
    a: "Main agent",
    b: "Subagent (unspecified)",
    c: "explorer",
    d: undefined,
    e: "Subagent (unspecified)",
    f: "Subagent (unspecified)",
    g: "Subagent (unspecified)"
  });
});
