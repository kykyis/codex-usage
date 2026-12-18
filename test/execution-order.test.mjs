import test from "node:test";
import assert from "node:assert/strict";
import { orderExecutionEvents } from "../src/collector/execution-order.mjs";

test("ordering preserves unknown timestamp slots and event identity", () => {
  const late = { id: "1", timestamp: "2026-01-02T00:00:00Z" };
  const unknown = { id: "2", timestamp: null };
  const early = { id: "3", timestamp: "2026-01-01T00:00:00Z" };
  const invalid = { id: "4", timestamp: "invalid" };
  const input = [late, unknown, early, invalid];
  const ordered = orderExecutionEvents(input);

  assert.deepEqual(ordered, [early, unknown, late, invalid]);
  assert.equal(ordered[0], early);
  assert.equal(ordered[1], unknown);
  assert.equal(input[0], late);
});

test("ordering uses supplied ordinal for equal timestamps", () => {
  const timestamp = "2026-01-01T00:00:00Z";
  const first = { id: "turn:first", timestamp, ordinal: "1" };
  const second = { id: "turn:second", timestamp, ordinal: "2" };

  assert.deepEqual(
    orderExecutionEvents([second, first], (node) => Number(node.ordinal)),
    [first, second]
  );
  assert.deepEqual(orderExecutionEvents([]), []);
});
