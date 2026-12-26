import test from "node:test";
import assert from "node:assert/strict";
import { createExecutionHistory } from "../src/ui/execution-view-state.mjs";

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
