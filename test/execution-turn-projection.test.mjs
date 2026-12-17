import test from "node:test";
import assert from "node:assert/strict";
import { projectTurns } from "../src/collector/execution-turn-projection.mjs";
const boundary = (turnId, id) => ({ threadId: "a", turnId, id: String(id), type: "task_started" });
const event = (id, turnId) => ({ id: String(id), threadId: "a", turnId, kind: "shell" });

test("cross-turn cell membership becomes a reference without moving or duplicating events", () => {
  const events = [event(3, "first"), event(4, "first"), event(5, "second"), event(6, undefined)];
  const relations = new Map(["4", "5", "6"].map((id) => [id, { parentId: "3" }]));
  const projection = projectTurns(events, [boundary("first", 1), boundary("second", 2)], relations);
  const first = 'turn:["a","first"]',
    second = 'turn:["a","second"]';

  assert.equal(projection.parents.get("3"), first);
  assert.equal(projection.parents.get("4"), "3");
  assert.equal(projection.parents.get("5"), second);
  assert.equal(projection.parents.has("6"), false);
  assert.equal(projection.cellReferences.get("5"), "3");
  assert.equal(projection.cellReferences.get("6"), "3");
  assert.equal(relations.get("5").parentId, "3");
  const placed = [...projection.roots, ...[...projection.children.values()].flat()].filter((e) => e.kind !== "turn");

  assert.deepEqual(placed.map((e) => e.id).sort(), events.map((e) => e.id).sort());
});

test("unknown root timestamps retain ordinal slots among turns and standalone events", () => {
  const events = [
    { ...event(1), timestamp: "2026-01-01T00:00:03Z" },
    event(3),
    { ...event(5), timestamp: "2026-01-01T00:00:01Z" }
  ];
  const boundaries = [{ ...boundary("first", 2), timestamp: "2026-01-01T00:00:02Z" }, boundary("second", 4)];
  const result = projectTurns(events, boundaries, new Map());

  assert.deepEqual(
    result.roots.map((e) => e.id),
    ["5", 'turn:["a","first"]', "3", 'turn:["a","second"]', "1"]
  );
});

test("successive turns retain explicit ownership and unknown events remain standalone", () => {
  const events = [
    { ...event(2, "first"), kind: "call", callId: "x" },
    { ...event(3), kind: "call_output", callId: "x" },
    event(5, "second"),
    event(6),
    event(7, "missing"),
    { ...event(8, "second"), kind: "call", callId: "y" },
    { ...event(9, "first"), kind: "call_output", callId: "y" }
  ];
  const result = projectTurns(events, [boundary("first", 1), boundary("second", 4)], new Map());
  const first = 'turn:["a","first"]',
    second = 'turn:["a","second"]';

  assert.deepEqual(
    result.children.get(first).map((e) => e.id),
    ["2", "3", "9"]
  );
  assert.deepEqual(
    result.children.get(second).map((e) => e.id),
    ["5", "8"]
  );
  assert.deepEqual(
    result.roots.filter((e) => e.kind !== "turn").map((e) => e.id),
    ["6", "7"]
  );
  assert.equal(result.parents.size, 5);
});
