import test from "node:test";
import assert from "node:assert/strict";
import { aggregateUsage } from "../dist/src/core/aggregate.js";
const e = (sessionId, timestamp, role, model) => ({
  sessionId,
  timestamp,
  role,
  model,
  tokens: { input: 10, cached: 80, output: 5, reasoning: 5, total: 100 }
});

test("scope, half-open time window and bucket boundaries reconcile", () => {
  const a = aggregateUsage(
    [e("a", 0, "Main", "M"), e("b", 50, "Worker", "N"), e("a", 99, "Main", "M"), e("a", 100), e("a", -1), e("c", 20)],
    new Set(["a", "b"]),
    0,
    100,
    2
  );

  assert.equal(a.total.total, 300);
  assert.deepEqual(
    a.buckets.map((b) => b.tokens.total),
    [100, 200]
  );
  assert.deepEqual(
    a.agents.map((b) => b.tokens.total),
    [200, 100]
  );
  assert.deepEqual(
    a.models.map((b) => b.tokens.total),
    [200, 100]
  );
  assert.ok(Math.abs(a.cacheHitRatio - 800 / 9) < 1e-10);
});
test("unknown metadata remains visible", () => {
  const a = aggregateUsage([e("a", 1)], new Set(["a"]), 0, 10, 1);

  assert.equal(a.agents[0].name, "Unknown");
  assert.equal(a.models[0].share, 100);
});
test("empty interval has zero counts and unavailable ratio", () => {
  const a = aggregateUsage([], new Set(), 0, 10, 2);

  assert.equal(a.total.total, 0);
  assert.equal(a.cacheHitRatio, null);
  assert.deepEqual(a.agents, []);
});
test("rejects invalid intervals and inconsistent counters", () => {
  assert.throws(() => aggregateUsage([], new Set(), 10, 10));
  assert.throws(() => aggregateUsage([], new Set(), 0, 10, 0));
  const event = e("a", 1);

  event.tokens.total = 99;
  assert.throws(() => aggregateUsage([event], new Set(["a"]), 0, 10));
});

test("bucket distributions reconcile and preserve unknown labels", () => {
  const a = aggregateUsage([e("a", 1, "Main", "M"), e("a", 2, "Worker", "M"), e("a", 8)], new Set(["a"]), 0, 10, 2);

  assert.deepEqual(a.buckets[0].agents, [
    ["Main", 100],
    ["Worker", 100]
  ]);
  assert.deepEqual(a.buckets[0].models, [["M", 200]]);
  assert.deepEqual(a.buckets[1].models, [["Unknown", 100]]);

  for (const b of a.buckets) {
    for (const d of [b.agents, b.models]) {
      assert.equal(
        d.reduce((n, [, v]) => n + v, 0),
        b.tokens.total
      );
    }
  }
});

test("rolling edges retain exact totals and stable interior buckets", () => {
  const events = [e("a", 16), e("a", 18), e("a", 21), e("a", 74), e("a", 76), e("a", 78)];
  const ids = new Set(["a"]);
  const a = aggregateUsage(events, ids, 17, 77, 12);
  const b = aggregateUsage(events, ids, 18, 78, 12);
  const c = aggregateUsage(events, ids, 20, 80, 12);

  assert.equal(a.buckets.length, 13);
  assert.equal(c.buckets.length, 12);
  assert.deepEqual(a.buckets.slice(1, -1), b.buckets.slice(1, -1));
  assert.equal(a.total.total, 400);
  assert.equal(b.total.total, 400);
  assert.equal(c.total.total, 400);
  assert.equal(c.buckets[0].start, 20);
});
