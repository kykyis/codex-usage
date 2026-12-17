import assert from "node:assert/strict";
import { test } from "node:test";
import { mergePages, mergeRootPage, sameEvents } from "../src/ui/execution-pages.mjs";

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
  assert.deepEqual(mergeRootPage([event(2), event(3)], data, 2, true), { rows: [event(1), event(2), event(3)], before: null });
});

test("root refresh without total uses the server cursor", () => {
  const data = { events: [event(2), event(3)], nextBefore: 1 };
  assert.deepEqual(mergeRootPage([event(1), event(2)], data, undefined, true), { rows: [event(1), event(2), event(3)], before: 1 });
});
