import test from "node:test";
import assert from "node:assert/strict";
import { createSessionIndex } from "../dist/src/core/session-index.js";
const sessions = [
  { id: "a", projectId: "p", role: "Main agent" },
  { id: "b", role: "Explorer" },
  { id: "c", role: "Worker" },
  { id: "d", projectId: "p" },
  { id: "e", projectId: "q" },
  { id: "f" }
];
const edges = [
  { parentId: "a", childId: "b" },
  { parentId: "b", childId: "c" },
  { parentId: "a", childId: "c" }
];
const sorted = (x) => [...x.ids].sort();

test("session includes recursive descendants once", () => {
  const i = createSessionIndex(sessions, edges);

  assert.deepEqual(sorted(i.select("Session", "a")), ["a", "b", "c"]);
  assert.deepEqual(sorted(i.select("Session", "b")), ["b", "c"]);
});
test("project includes inherited project and independent sessions", () => {
  const i = createSessionIndex(sessions, edges);

  assert.deepEqual(sorted(i.select("Project", "b")), ["a", "b", "c", "d"]);
  assert.equal(i.select("Project", "f").available, false);
  assert.deepEqual(sorted(i.select("Global", "missing")), ["a", "b", "c", "d", "e", "f"]);
});
test("cycles terminate and missing intermediate metadata does not hide descendants", () => {
  const i = createSessionIndex(sessions, [
    ...edges,
    { parentId: "c", childId: "a" },
    { parentId: "c", childId: "missing" },
    { parentId: "missing", childId: "f" }
  ]);

  assert.deepEqual(sorted(i.select("Session", "a")), ["a", "b", "c", "f", "missing"]);
  assert.equal(i.roleOf("missing"), "Unknown");
});
test("conflicting inherited projects are unavailable", () => {
  const i = createSessionIndex(sessions, [...edges, { parentId: "e", childId: "b" }]);

  assert.equal(i.projectOf("b"), undefined);
  assert.equal(i.select("Project", "b").available, false);
});
test("explicit project wins and unknown roles stay unknown", () => {
  const i = createSessionIndex(sessions, [{ parentId: "a", childId: "e" }]);

  assert.equal(i.projectOf("e"), "q");
  assert.equal(i.roleOf("a"), "Main agent");
  assert.equal(i.roleOf("d"), "Unknown");
  assert.deepEqual(sorted(i.select("Project", "a")), ["a", "d"]);
});
test("duplicate metadata is rejected rather than silently overwritten", () => {
  assert.throws(() => createSessionIndex([sessions[0], sessions[0]], []));
});
