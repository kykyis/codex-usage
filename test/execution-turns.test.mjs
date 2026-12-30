import test from "node:test";
import assert from "node:assert/strict";
import { parseTurnBoundary, indexTurns, turnOwnership } from "../src/collector/execution-turns.mjs";
const boundary = (type, ordinal, threadId = "a", fields = {}) =>
  parseTurnBoundary({ type: "event_msg", payload: { type, turn_id: "t", ...fields } }, ordinal, threadId);
const lookup = (items, thread = "a") => indexTurns(items).get(JSON.stringify([thread, "t"]));

test("unique lifecycle, explicit duration and thread isolation", () => {
  const start = boundary("task_started", 1);
  const end = boundary("task_complete", 2, "a", { duration_ms: 0 });

  assert.equal(lookup([start]).status, "running");
  assert.equal(lookup([start, end]).status, "completed");
  assert.equal(lookup([start, end]).durationMs, 0);
  assert.equal(lookup([start, end]).durationSource, "explicit");
  assert.equal(lookup([start, end, boundary("turn_aborted", 3, "b")], "b").status, "aborted");
});
test("conflicting boundaries never become a valid lifecycle", () => {
  const start = boundary("task_started", 1);
  const end = boundary("task_complete", 2);

  for (const items of [
    [start, start, end],
    [start, end, end],
    [boundary("task_started", 3), end]
  ]) {
    assert.equal(lookup(items).status, "unknown");
    assert.equal(lookup(items).conflict, true);
  }

  assert.equal(lookup([boundary("task_complete", 2, "a", { duration_ms: -1 })]).durationMs, null);
  assert.equal(indexTurns([boundary("task_started", 1, "a", { turn_id: " " })]).size, 0);
});

test("ownership uses explicit IDs and only unique same-thread call pairs", () => {
  const index = indexTurns([
    boundary("task_started", 1),
    boundary("task_complete", 2),
    boundary("task_started", 3, "b")
  ]);
  const call = { id: "4", threadId: "a", kind: "call", callId: "c", turnId: "t" };
  const output = { id: "5", threadId: "a", kind: "call_output", callId: "c" };

  assert.equal(turnOwnership([call, output], index).get("5"), "t");
  assert.equal(turnOwnership([call, { ...output, threadId: "b" }], index).has("5"), false);
  assert.equal(turnOwnership([call, { ...output, turnId: "missing" }], index).has("5"), false);
  assert.equal(turnOwnership([call, { ...call, id: "6" }, output], index).has("5"), false);
  assert.equal(
    turnOwnership([{ id: "7", threadId: "a", kind: "shell", turnId: "t", timestamp: "2099-01-01" }], index).get("7"),
    "t"
  );
});

test("terminal error and optional observed metrics are independent of duration", () => {
  const start = boundary("task_started", 1, "a", { model_context_window: 262144 });
  const end = boundary("task_complete", 2, "a", { error: { message: "private error" }, time_to_first_token_ms: 0 });
  const turn = lookup([start, end]);

  assert.equal(turn.status, "failed");
  assert.equal(turn.durationMs, null);
  assert.equal(turn.ttftMs, 0);
  assert.equal(turn.modelContextWindow, 262144);
  assert.equal(JSON.stringify(turn).includes("private error"), false);
  assert.equal(lookup([start, boundary("turn_aborted", 2, "a", { error: {} })]).status, "aborted");
  assert.equal(
    lookup([
      boundary("task_started", 1, "a", { model_context_window: -1 }),
      boundary("task_complete", 2, "a", { error: null, time_to_first_token_ms: -1 })
    ]).modelContextWindow,
    null
  );
  assert.equal(
    lookup([start, boundary("task_complete", 2, "a", { error: null, time_to_first_token_ms: -1 })]).ttftMs,
    null
  );
});
