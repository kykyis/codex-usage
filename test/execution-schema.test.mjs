import test from "node:test";
import assert from "node:assert/strict";
import { executionTools, validateExecution, decodeExecutionRequest } from "../dist/src/shared/execution-schema.js";

const tool = (kind) => executionTools.find((entry) => entry.name === "execution_" + kind);

test("execution request schema accepts supported operations", () => {
  assert.equal(validateExecution(tool("agents"), {}), true);
  assert.equal(validateExecution(tool("events"), { before: 0, limit: 200, view: "turn" }), true);
  assert.equal(validateExecution(tool("detail"), { eventId: "1", generation: "g", offset: 0 }), true);
});

test("execution request schema rejects malformed boundary values", () => {
  for (const args of [
    null,
    [],
    { extra: true },
    { limit: 0 },
    { limit: 201 },
    { before: -1 },
    { before: 1.5 },
    { view: "other" },
    { agentId: "" },
    { agentId: "a".repeat(257) }
  ]) {
    assert.equal(validateExecution(tool("events"), args), false);
  }

  assert.equal(validateExecution(tool("agents"), { agentId: "a" }), false);
  assert.equal(validateExecution(tool("detail"), { eventId: "1" }), false);
  assert.equal(validateExecution(tool("detail"), { generation: "g" }), false);
});

test("decoder preserves validated arguments and rejects unknown tools", () => {
  const args = { eventId: "1", generation: "g", offset: 0 };

  assert.deepEqual(decodeExecutionRequest("execution_detail", args), { kind: "detail", args });
  assert.equal(decodeExecutionRequest("execution_detail", args).args, args);
  assert.equal(decodeExecutionRequest("execution_detail", { eventId: "1" }), null);
  assert.equal(decodeExecutionRequest("execution_unknown", {}), null);
});
