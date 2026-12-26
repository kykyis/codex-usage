import test from "node:test";
import assert from "node:assert/strict";
import { createSessionParser } from "../src/collector/session-parser.mjs";

test("parser processes complete records without filesystem and resumes checkpoint", () => {
  const checkpoint = {};
  const create = () => () => ({ kind: "ignored" });
  const first = createSessionParser(create, undefined, checkpoint);

  first.accept(JSON.stringify({ type: "session_meta", payload: { id: "a", subagent_history_start_ordinal: 2 } }));
  first.accept("invalid");
  const result = first.finish(100);

  assert.equal(result.metadata.id, "a");
  assert.equal(result.gaps, 1);
  assert.equal(checkpoint.offset, 100);
  const next = createSessionParser(create, undefined, checkpoint);

  next.accept(JSON.stringify({ type: "turn_context", ordinal: 1, payload: { model: "ignored" } }));
  next.accept(JSON.stringify({ type: "turn_context", ordinal: 2, payload: { model: "active" } }));
  assert.equal(next.finish(200).gaps, 1);
  assert.equal(checkpoint.model, "active");
  assert.equal(checkpoint.offset, 200);
});
