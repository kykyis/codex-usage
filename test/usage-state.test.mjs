import test from "node:test";
import assert from "node:assert/strict";
import { createUsageState } from "../src/ui/usage-state.mjs";
const response = (total, complete = false) => ({
  result: {
    structuredContent: {
      available: true,
      total: { total },
      buckets: [{}],
      agents: [],
      models: [],
      coverage: { complete }
    }
  }
});

test("initial, refresh, empty and partial coverage", () => {
  const s = createUsageState();

  assert.equal(s.start().kind, "loading");
  assert.equal(s.receive(response(42)).kind, "ready");
  assert.equal(s.start().kind, "refreshing");
  assert.equal(s.receive(response(0)).message, "No recorded usage · partial coverage");
  assert.equal(s.receive(response(0, true)).message, "No recorded usage");
});
test("errors preserve same-filter data; reset and unavailable discard it", () => {
  const s = createUsageState();

  assert.equal(s.fail().retain, false);
  s.receive(response(42));
  assert.equal(s.receive({ error: { code: -32603 } }).retain, true);
  assert.equal(s.receive({ result: { isError: true } }).kind, "error");
  assert.equal(s.fail("Request timed out").message, "Request timed out · showing previous data");
  assert.equal(s.reset().retain, false);
  assert.equal(s.fail().retain, false);
  s.receive(response(42));
  assert.equal(s.receive({ result: { structuredContent: { available: false } } }).kind, "unavailable");
  assert.equal(s.fail().retain, false);
  assert.equal(s.receive({}).kind, "error");
  assert.equal(s.receive(response(12)).kind, "ready");
});
