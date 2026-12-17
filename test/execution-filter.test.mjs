import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesFilter } from "../src/ui/execution-event-renderer.mjs";

test("execution filters preserve matching events and matching groups", () => {
  const shell = { kind: "shell" };
  assert.equal(matchesFilter(shell, "all"), true);
  assert.equal(matchesFilter(shell, ""), true);
  assert.equal(matchesFilter(shell, "shell"), true);
  assert.equal(matchesFilter(shell, "message"), false);
  assert.equal(matchesFilter({ kind: "turn", group: { childKinds: ["shell"] } }, "shell"), true);
});

test("script leaves remain visible under an unrelated filter", () => {
  assert.equal(matchesFilter({ kind: "script" }, "message", true), true);
});
