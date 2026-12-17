import test from "node:test";
import assert from "node:assert/strict";
import {
  observeTerminalSessions as observe,
  unmatchedTerminalSessions
} from "../src/collector/execution-terminal-sessions.mjs";
const record = (full, section) => ({
  type: "world_state",
  payload: { full, state: section === undefined ? {} : { command_sessions: section } }
});

test("terminal snapshot patches preserve status, remove handles and reset on full", () => {
  let s = observe(null, record(true, { sessions: { 123: { session_id: 123, status: "Running" } }, omitted: 2 }), 1);

  s = observe(s, record(false, { sessions: { 123: { in_use: true }, 456: { status: "Exited" } } }), 2);
  assert.equal(s.sessions.get("123").status, "Running");
  assert.equal(s.sessions.get("456").status, "Exited");
  assert.equal(s.omitted, 2);
  assert.equal(unmatchedTerminalSessions(s, [{ kind: "shell", processId: "123" }]).length, 1);
  s = observe(s, record(false, { sessions: { 123: null } }), 3);
  assert.equal(s.sessions.has("123"), false);
  assert.equal(observe(s, record(true, undefined), 4), null);
  assert.equal(observe(s, { type: "compacted" }, 4), null);
});
test("conflicting identity and unknown status never invent a process", () => {
  const s = observe(
    null,
    record(true, { sessions: { 123: { session_id: 456, status: "Running" }, 456: { status: "unknown" } } }),
    1
  );

  assert.equal(s.sessions.has("123"), false);
  assert.equal(s.sessions.get("456").status, null);
});
