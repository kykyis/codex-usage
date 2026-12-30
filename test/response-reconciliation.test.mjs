import test from "node:test";
import assert from "node:assert/strict";
import { reconcileResponses } from "../src/collector/response-reconciliation.mjs";

const tokens = { input: 10, cached: 2, output: 3, reasoning: 1 };
const event = (timestamp, model) => ({ sessionId: "a", timestamp, tokens, model });

test("unique response enriches legacy without changing totals or timestamp", () => {
  const legacy = [event(6000, "old")];
  const result = reconcileResponses({
    legacy,
    responses: [{ id: "r", event: event(1000, "new") }],
    conflicts: new Set(),
    hasLegacy: true,
    gaps: 0
  });

  assert.deepEqual(result, { selected: [event(6000, "new")], gaps: 0 });
  assert.equal(legacy[0].model, "old");
});

test("ambiguous response attribution preserves totals and reports gaps", () => {
  const result = reconcileResponses({
    legacy: [event(6000, "old")],
    responses: [
      { id: "a", event: event(2000, "one") },
      { id: "b", event: event(3000, "two") }
    ],
    conflicts: new Set(),
    hasLegacy: true,
    gaps: 0
  });

  assert.deepEqual(result, { selected: [event(6000, undefined)], gaps: 3 });
});

test("response-only mode excludes conflicting IDs", () => {
  const valid = event(1000, "new");

  assert.deepEqual(
    reconcileResponses({
      legacy: [],
      responses: [
        { id: "a", event: valid },
        { id: "b", event: event(2000, "bad") }
      ],
      conflicts: new Set(["b"]),
      hasLegacy: false,
      gaps: 1
    }),
    { selected: [valid], gaps: 1 }
  );
});
