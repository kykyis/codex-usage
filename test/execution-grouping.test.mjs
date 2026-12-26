import test from "node:test";
import assert from "node:assert/strict";
import { groupExecution } from "../src/collector/execution-grouping.mjs";
const ts = (n) => new Date(n).toISOString();
const call = (id, n, toolName = "exec", waitCellId) => ({
  id: String(id),
  threadId: "root",
  kind: "call",
  callId: "c" + id,
  toolName,
  waitCellId,
  timestamp: ts(n)
});
const out = (id, c, n, state = "completed", cellId = null) => ({
  id: String(id),
  threadId: "root",
  kind: "call_output",
  callId: "c" + c,
  timestamp: ts(n),
  cellHeader: { state, cellId }
});
const shell = (id, n, end = n) => ({
  id: String(id),
  threadId: "root",
  kind: "shell",
  startedAt: n,
  completedAt: end,
  itemId: "exec-" + id
});

test("yield, wait, late completion and detached process", () => {
  const r = groupExecution([
    call(1, 0),
    out(2, 1, 100, "running", "g4:42"),
    shell(3, 200, 700),
    call(4, 300, "wait", "g4:42"),
    out(5, 4, 400),
    shell(6, 1800000)
  ]);

  assert.equal(r.groups[0].end, 400);
  assert.deepEqual(r.relations.get("3"), {
    parentId: "1",
    relation: "inferred_cell",
    lateCompletion: "after_terminal"
  });
  assert.equal(r.relations.get("6").relation, "unlinked");
});
test("overlap priority, ambiguity and grace", () => {
  const r = groupExecution([
    call(1, 0),
    out(2, 1, 100, "running", "a"),
    call(3, 200),
    out(4, 3, 300, "running", "b"),
    shell(5, 250),
    shell(6, 350),
    call(7, 400, "wait", "a"),
    out(8, 7, 500),
    call(9, 600, "wait", "b"),
    out(10, 9, 700),
    shell(11, 800),
    shell(12, 801)
  ]);

  assert.equal(r.relations.get("5").relation, "inferred_priority");
  assert.equal(r.relations.get("6").relation, "ambiguous");
  assert.equal(r.relations.get("11").relation, "inferred_grace");
  assert.equal(r.relations.get("12").relation, "unlinked");
});
test("exact cell ID and thread isolation", () => {
  const r = groupExecution([
    call(1, 0),
    out(2, 1, 100, "running", "g4:42"),
    call(3, 200, "wait", "g4:4"),
    out(4, 3, 300),
    { ...shell(5, 50), threadId: "child" }
  ]);

  assert.equal(r.groups[0].end, 100);
  assert.equal(r.relations.has("3"), false);
  assert.equal(r.relations.get("5").relation, "unlinked");
});

test("sweep handles completion order, missing start and distant cells", () => {
  const r = groupExecution([
    call(1, 0),
    out(2, 1, 100),
    call(3, 1000),
    out(4, 3, 1100),
    shell(5, 1050),
    shell(6, 50, 2000),
    shell(7, null),
    shell(8, 201)
  ]);

  assert.equal(r.relations.get("5").parentId, "3");
  assert.equal(r.relations.get("6").parentId, "1");
  assert.equal(r.relations.get("7").relation, "unlinked");
  assert.equal(r.relations.get("8").relation, "unlinked");
});
test("duplicate direct IDs cannot establish exact direct relation", () => {
  const direct = call(1, 0, "query");
  const item = { ...shell(2, 10), itemId: direct.callId };

  assert.equal(groupExecution([direct, item]).relations.get("2").relation, "direct");
  assert.equal(groupExecution([direct, item, { ...item, id: "3" }]).relations.get("2").relation, "unlinked");
});
