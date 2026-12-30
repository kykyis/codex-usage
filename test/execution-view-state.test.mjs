import test from "node:test";
import assert from "node:assert/strict";
import { createExecutionHistory, createTerminalDiagnosticsState } from "../src/ui/execution-view-state.mjs";

test("execution history preserves unrelated fields across partial updates", () => {
  const history = createExecutionHistory();
  const rows = [{ id: "event" }];

  history.update({ rows, before: 12, generation: "g1", lineage: "l1" });
  history.update({ sourceLineage: "s1" });

  assert.equal(history.rows, rows);
  assert.equal(history.before, 12);
  assert.equal(history.generation, "g1");
  assert.deepEqual(history.snapshot(), { rows, before: 12, generation: "g1", lineage: "l1", sourceLineage: "s1" });
});

test("execution history reset clears all pagination and lineage state", () => {
  const history = createExecutionHistory();

  history.update({ rows: [{ id: "event" }], before: 12, generation: "g1", lineage: "l1", sourceLineage: "s1" });
  history.clear();

  assert.deepEqual(history.snapshot(), {
    rows: [],
    before: undefined,
    generation: undefined,
    lineage: undefined,
    sourceLineage: undefined
  });
});

test("execution history snapshots do not expose mutable state fields", () => {
  const history = createExecutionHistory();

  history.update({ before: 12 });
  const snapshot = history.snapshot();

  snapshot.before = 99;

  assert.equal(history.before, 12);
});

test("terminal diagnostics detect appearance, unchanged values and disappearance", () => {
  const diagnostics = createTerminalDiagnosticsState(() => {});
  const data = { observedSessions: [{ id: "session" }], terminalOmitted: 2 };

  assert.equal(diagnostics.update(data), true);
  assert.equal(diagnostics.hasSessions, true);
  assert.equal(diagnostics.hasDiagnostics, true);
  assert.equal(diagnostics.update({ ...data, observedSessions: [{ id: "session" }] }), false);
  assert.equal(diagnostics.update({}), true);
  assert.equal(diagnostics.hasDiagnostics, false);
  assert.equal(diagnostics.update({}), false);
});

test("terminal diagnostics render current values and clear on reset", () => {
  const calls = [];
  const diagnostics = createTerminalDiagnosticsState((...args) => calls.push(args));
  const list = {};

  diagnostics.update({ terminalPollingUnavailable: true });
  assert.equal(diagnostics.hasDiagnostics, true);
  diagnostics.render(list);
  diagnostics.clear();
  diagnostics.render(list);

  assert.deepEqual(calls, [
    [list, [], null, true],
    [list, [], null, null]
  ]);
});
