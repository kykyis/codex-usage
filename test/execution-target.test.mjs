import assert from "node:assert/strict";
import test from "node:test";

import { createJumpState, createRequestQueue } from "../src/ui/execution-pages.mjs";
import { createExecutionTarget } from "../src/ui/execution-target.mjs";

function fixture(page) {
  const jump = createJumpState();
  const requests = createRequestQueue();
  const expanded = new Set();
  const calls = [];

  jump.start("target", false);
  const target = createExecutionTarget({
    jump,
    requests,
    expanded,
    getPage: () => page,
    refresh: () => calls.push("refresh"),
    render: () => calls.push("render"),
    revealExecutionTarget: (id, cell, isCurrent) => calls.push(["reveal", id, cell, isCurrent()]),
    loadDetail: (id) => calls.push(id),
    setStatus: (message, level) => calls.push([message, level]),
    clearPendingRequests: () => requests.clearQueued()
  });

  return { jump, requests, expanded, calls, target, req: { jumpSerial: jump.serial, args: { targetId: "target" } } };
}

test("target resolution ignores responses from superseded jumps", () => {
  const { jump, target, req, calls } = fixture(undefined);

  jump.start("new-target", false);
  target.receiveTarget(req, {});

  assert.equal(jump.target, "new-target");
  assert.deepEqual(calls, []);
});

test("target resolution extends the loaded suffix using its cursor", () => {
  const { target, req, requests, calls } = fixture({ events: [], before: 12 });

  target.receiveTarget(req, {});

  assert.deepEqual(requests.take(), { kind: "events", before: 12, locateTarget: "target" });
  assert.deepEqual(calls, ["refresh"]);
});

test("target resolution stops when history is exhausted", () => {
  const { target, req, jump, requests, calls } = fixture({ events: [], before: null });

  target.receiveTarget(req, {});

  assert.equal(jump.target, undefined);
  assert.equal(requests.hasPending(), false);
  assert.deepEqual(calls, [["Target unavailable in loaded history", "error"]]);
});

test("target resolution expands a loaded ancestor before requesting its children", () => {
  const { target, req, expanded, requests, calls } = fixture({ events: [{ id: "parent" }], before: null });

  target.receiveTarget(req, { targetParent: "parent" });

  assert.equal(expanded.has("parent"), true);
  assert.deepEqual(requests.take(), { kind: "events", parentId: "parent", targetId: "target" });
  assert.deepEqual(calls, ["render", "refresh"]);
});

test("stale target recovery retries once and then refreshes history", () => {
  const { target, req, jump, requests, calls } = fixture(undefined);

  requests.enqueue({ kind: "detail", eventId: "old" });
  target.receiveUnavailableTarget(req, { stale: true });

  assert.deepEqual(requests.take(), { kind: "events", locateTarget: "target" });
  assert.equal(requests.hasQueued(), false);
  assert.equal(jump.target, "target");

  target.receiveUnavailableTarget(req, { stale: true });

  assert.equal(jump.target, undefined);
  assert.deepEqual(requests.take(), { kind: "events" });
  assert.deepEqual(calls, ["refresh", ["Target unavailable · refresh history", "error"], "refresh"]);
});

test("loaded target reveals through the injected browser adapter", () => {
  const { target, req, jump, expanded, calls } = fixture({ events: [{ id: "target" }], before: null });

  target.receiveTarget(req, {});

  assert.equal(jump.target, undefined);
  assert.equal(expanded.has("target"), true);
  assert.deepEqual(calls, ["render", ["reveal", "target", false, true], "target"]);
});
