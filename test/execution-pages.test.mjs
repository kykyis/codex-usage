import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mergePages,
  mergeRootPage,
  sameEvents,
  executionRequest,
  orderedEvents,
  mergeDetail,
  stalledCursor,
  createRequestQueue,
  rootRenderStrategy,
  createPageRestoration,
  createJumpState,
  createDetailState,
  createChildPageState,
  createRootPageRequest
} from "../src/ui/execution-pages.mjs";

const event = (id, extra = {}) => ({ id: String(id), timestamp: new Date(id * 1000).toISOString(), ...extra });

test("older pages preserve order and deduplicate overlapping events", () => {
  const older = [event(1), event(2)];
  const newer = [event(2), event(3)];

  assert.deepEqual(mergePages(older, newer), [event(1), event(2), event(3)]);
});

test("sameEvents detects changes in overlapping events", () => {
  assert.equal(sameEvents([event(2)], [event(1), event(2)]), true);
  assert.equal(sameEvents([event(2, { status: "failed" })], [event(2)]), false);
  assert.equal(sameEvents([event(3)], [event(2)]), false);
});

test("root refresh preserves loaded history and replaces overlapping records", () => {
  const rows = [event(1), event(2), event(3)];
  const updated = event(3, { status: "completed" });
  const result = mergeRootPage(rows, { events: [updated, event(4)], total: 6, nextBefore: 4 }, undefined, true);

  assert.deepEqual(result, { rows: [event(1), event(2), updated, event(4)], before: 2 });
  assert.deepEqual(rows, [event(1), event(2), event(3)]);
});

test("root refresh replaces a disconnected suffix", () => {
  const data = { events: [event(8), event(9)], total: 9, nextBefore: 7 };

  assert.deepEqual(mergeRootPage([event(1)], data, undefined, true), { rows: data.events, before: 7 });
});

test("root pagination uses the server cursor and preserves the loaded suffix", () => {
  const data = { events: [event(1), event(2)], nextBefore: null, total: 3 };

  assert.deepEqual(mergeRootPage([event(2), event(3)], data, 2, true), {
    rows: [event(1), event(2), event(3)],
    before: null
  });
});

test("root refresh without total uses the server cursor", () => {
  const data = { events: [event(2), event(3)], nextBefore: 1 };

  assert.deepEqual(mergeRootPage([event(1), event(2)], data, undefined, true), {
    rows: [event(1), event(2), event(3)],
    before: 1
  });
});

const context = { revision: 3, jumpSerial: 5, agentId: "agent", grouped: true, mode: "turn", generation: "g1" };

test("agent discovery excludes selected agent and generation", () => {
  assert.deepEqual(executionRequest({ kind: "agents" }, context).args, {});
});

test("root refresh omits generation while preserving view", () => {
  assert.deepEqual(executionRequest({ kind: "events" }, context).args, { agentId: "agent", view: "turn" });
});

test("pagination and navigation preserve generation", () => {
  for (const args of [{ before: 0 }, { parentId: "cell" }, { targetId: "event" }]) {
    assert.deepEqual(executionRequest({ kind: "events", ...args }, context).args, {
      ...args,
      agentId: "agent",
      view: "turn",
      generation: "g1"
    });
  }
});

test("detail request excludes view and preserves generation", () => {
  assert.deepEqual(executionRequest({ kind: "detail", eventId: "event", offset: 0 }, context).args, {
    eventId: "event",
    offset: 0,
    agentId: "agent",
    generation: "g1"
  });
});

test("timeline navigation keeps locate target outside transport arguments", () => {
  const request = executionRequest({ kind: "events", locateTarget: "event" }, { ...context, grouped: false });

  assert.equal(request.locateTarget, "event");
  assert.equal(request.revision, 3);
  assert.equal(request.jumpSerial, 5);
  assert.deepEqual(request.args, { agentId: "agent" });
});

test("newest-first ordering does not mutate the source page", () => {
  const events = [event(1), event(2), event(3)];

  assert.deepEqual(orderedEvents(events, true), [event(3), event(2), event(1)]);
  assert.deepEqual(orderedEvents(events, false), [event(1), event(2), event(3)]);
  assert.deepEqual(events, [event(1), event(2), event(3)]);
});

test("new lineage replaces previously loaded history", () => {
  const data = { events: [event(3)], total: 10, nextBefore: 9 };

  assert.deepEqual(mergeRootPage([event(1), event(2)], data, undefined, false), { rows: data.events, before: 9 });
});

test("zero cursor is treated as an explicit pagination request", () => {
  const data = { events: [event(1)], total: 2, nextBefore: null };

  assert.deepEqual(mergeRootPage([event(2)], data, 0, true), { rows: [event(1), event(2)], before: null });
});

test("empty refresh with no remaining history has a null cursor", () => {
  assert.deepEqual(mergeRootPage([], { events: [], total: 0, nextBefore: null }, undefined, true), {
    rows: [],
    before: null
  });
});

test("detail chunks append only for nonzero offsets", () => {
  const previous = { text: "first" };
  const data = { event: { id: "1", text: "second" }, nextOffset: null };

  assert.deepEqual(mergeDetail(previous, 5, data), { id: "1", text: "firstsecond", nextOffset: null });
  assert.deepEqual(mergeDetail(previous, 0, data), { id: "1", text: "second", nextOffset: null });
  assert.deepEqual(previous, { text: "first" });
});

test("cursor validation rejects nonadvancing event pages only", () => {
  assert.equal(stalledCursor("events", 5, 5), true);
  assert.equal(stalledCursor("events", 5, 6), true);
  assert.equal(stalledCursor("events", 5, 0), false);
  assert.equal(stalledCursor("events", 0, 0), true);
  assert.equal(stalledCursor("events", 5, null), false);
  assert.equal(stalledCursor("events", 5, NaN), false);
  assert.equal(stalledCursor("detail", 5, 5), false);
});

test("priority requests replace each other without consuming queued work", () => {
  const queue = createRequestQueue();
  const first = { kind: "detail", eventId: "a" };
  const second = { kind: "events", parentId: "b" };

  queue.enqueue(first);
  queue.enqueue(second);
  queue.prioritize({ kind: "agents" });
  queue.prioritize({ kind: "events", targetId: "c" });

  assert.deepEqual(queue.take(), { kind: "events", targetId: "c" });
  assert.equal(queue.hasQueued(), true);
  assert.deepEqual(queue.take(), first);
  assert.deepEqual(queue.take(), second);
  assert.equal(queue.hasPending(), false);
  assert.deepEqual(queue.take(), { kind: "events" });
});

test("clearing priority and queued requests are independent", () => {
  const queue = createRequestQueue();

  queue.enqueue({ kind: "detail", eventId: "a" });
  queue.prioritize({ kind: "agents" });
  queue.clearQueued();
  assert.equal(queue.hasQueued(), false);
  assert.equal(queue.hasPending(), true);
  assert.deepEqual(queue.take(), { kind: "agents" });

  queue.enqueue({ kind: "detail", eventId: "b" });
  queue.prioritize({ kind: "agents" });
  queue.clearPriority();
  assert.deepEqual(queue.take(), { kind: "detail", eventId: "b" });
  assert.equal(queue.hasPending(), false);
});

const renderState = {
  sameLineage: true,
  sameGeneration: true,
  before: undefined,
  locating: false,
  hasTerminalDiagnostics: false,
  canAppend: true,
  canReconcile: true
};

test("root rendering reconciles only compatible refreshes", () => {
  assert.equal(rootRenderStrategy(renderState), "reconcile");

  for (const change of [
    { sameLineage: false },
    { sameGeneration: false },
    { locating: true },
    { hasTerminalDiagnostics: true },
    { canReconcile: false }
  ]) {
    assert.equal(rootRenderStrategy({ ...renderState, ...change }), "replace");
  }
});

test("root pagination appends only with a compatible generation and renderer", () => {
  const page = { ...renderState, before: 0 };

  assert.equal(rootRenderStrategy(page), "append");
  assert.equal(rootRenderStrategy({ ...page, sameLineage: false }), "append");
  assert.equal(rootRenderStrategy({ ...page, sameGeneration: false }), "replace");
  assert.equal(rootRenderStrategy({ ...page, canAppend: false }), "replace");
});

test("restoration retains maximum loaded depth across successive generations", () => {
  const restoration = createPageRestoration();

  restoration.remember(4, new Map([["a", { events: [event(1), event(2)] }]]));
  restoration.remember(
    2,
    new Map([
      ["a", { events: [event(1)] }],
      ["b", { events: [event(3)] }]
    ])
  );

  assert.equal(restoration.needsRoot(true, 0, 3), true);
  assert.equal(restoration.needsChild("a", 0, 1), true);
  assert.equal(restoration.needsChild("b", 0, 1), false);
  assert.equal(restoration.needsRoot(true, 0, 4), false);
  assert.equal(restoration.needsRoot(true, 0, 1), false);
  assert.equal(restoration.needsChild("a", 0, 2), false);
  assert.equal(restoration.needsChild("a", 0, 1), false);
});

test("restoration stops at exhausted cursors and clears on unrelated history", () => {
  const restoration = createPageRestoration();
  const pages = new Map([["a", { events: [event(1), event(2)] }]]);

  restoration.remember(4, pages);
  assert.equal(restoration.needsRoot(true, null, 1), false);
  assert.equal(restoration.needsChild("a", null, 1), false);
  assert.equal(restoration.needsChild("a", 0, 1), false);

  restoration.remember(4, pages);
  assert.equal(restoration.needsRoot(false, 0, 1), false);
  restoration.clear();
  assert.equal(restoration.needsRoot(true, 0, 1), false);
  assert.equal(restoration.needsChild("a", 0, 1), false);
});

test("navigation retries once per target and invalidates obsolete requests", () => {
  const jump = createJumpState();

  jump.start("a", true);
  const serial = jump.serial;

  assert.equal(jump.target, "a");
  assert.equal(jump.cell, true);
  assert.equal(jump.retry(), true);
  assert.equal(jump.retry(), false);

  jump.start("b", false);
  assert.equal(jump.serial, serial + 1);
  assert.equal(jump.target, "b");
  assert.equal(jump.cell, false);
  assert.equal(jump.retry(), true);

  jump.invalidate();
  assert.equal(jump.target, undefined);
  assert.equal(jump.serial, serial + 2);
});

test("clearing a revealed target preserves its serial until invalidation", () => {
  const jump = createJumpState();

  jump.start("a", true);
  const serial = jump.serial;

  jump.clear();
  assert.equal(jump.target, undefined);
  assert.equal(jump.serial, serial);
  assert.equal(jump.cell, true);
  jump.invalidate();
  assert.notEqual(jump.serial, serial);
});

test("detail requests deduplicate pending work and allow explicit retry", () => {
  const state = createDetailState();

  assert.equal(state.needsLoad("a"), true);
  assert.equal(state.begin("a"), true);
  assert.equal(state.begin("a"), false);
  assert.equal(state.needsLoad("a"), false);
  state.complete("a");
  state.fail("a", 5);
  assert.equal(state.needsLoad("a"), false);
  assert.equal(state.failed.get("a"), 5);
  assert.equal(state.begin("a"), true);
  assert.equal(state.failed.has("a"), false);
});

test("detail cache appends chunks and clears independently of pending requests", () => {
  const state = createDetailState();

  state.begin("a");
  state.accept(0, { event: { id: "a", text: "first" }, nextOffset: 5 });
  state.complete("a");
  state.begin("a");
  state.accept(5, { event: { id: "a", text: "second" }, nextOffset: null });
  assert.equal(state.details.get("a").text, "firstsecond");
  state.clearCache();
  assert.equal(state.needsLoad("a"), false);
  state.clearPending();
  assert.equal(state.needsLoad("a"), true);
});

test("child page requests deduplicate independently by parent", () => {
  const state = createChildPageState();

  assert.equal(state.begin("a"), true);
  assert.equal(state.begin("a"), false);
  assert.equal(state.begin("b"), true);
  state.complete("a");
  assert.equal(state.begin("a"), true);
  assert.equal(state.begin("b"), false);
});

test("child pagination merges older events and replaces the first page", () => {
  const state = createChildPageState();

  state.accept("a", undefined, { events: [event(2), event(3)], nextBefore: 2 });
  const page = state.accept("a", 2, { events: [event(1), event(2)], nextBefore: null });

  assert.deepEqual(page, { events: [event(1), event(2), event(3)], before: null });
  assert.equal(state.pages.get("a"), page);
  state.accept("a", undefined, { events: [event(4)], nextBefore: 3 });
  assert.deepEqual(state.pages.get("a"), { events: [event(4)], before: 3 });
});

test("child page reset preserves pages only when clearing pending requests", () => {
  const state = createChildPageState();

  state.accept("a", undefined, { events: [event(1)], nextBefore: null });
  state.begin("a");
  state.clearPending();

  assert.equal(state.pages.has("a"), true);
  assert.equal(state.begin("a"), true);
  state.clear();
  assert.equal(state.pages.size, 0);
  assert.equal(state.begin("a"), true);
});

test("root page requests reject missing cursors and duplicate pending cursors", () => {
  const request = createRootPageRequest();

  assert.equal(request.begin(null), false);
  assert.equal(request.begin(undefined), false);
  assert.equal(request.begin(12), true);
  assert.equal(request.begin(12), false);
  assert.equal(request.begin(6), true);
  request.complete(12);
  assert.equal(request.begin(6), false);
  request.complete(6);
  assert.equal(request.begin(6), true);
  request.clear();
  assert.equal(request.begin(6), true);
});
