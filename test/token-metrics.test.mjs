import assert from "node:assert/strict";
import test from "node:test";
import { cacheHitRatio, formatTokens, splitTokenUsage } from "../dist/src/core/token-metrics.js";

test("splits provider totals into disjoint categories", () => {
  const actual = splitTokenUsage({
    inputTokens: 1_000,
    cachedInputTokens: 800,
    outputTokens: 200,
    reasoningOutputTokens: 150,
  });
  assert.deepEqual(actual, { input: 200, cached: 800, output: 50, reasoning: 150, total: 1_200 });
  assert.equal(actual.input + actual.cached + actual.output + actual.reasoning, actual.total);
  assert.equal(cacheHitRatio(actual), 80);
});

test("zero input has unavailable hit ratio", () => {
  assert.equal(cacheHitRatio({ input: 0, cached: 0 }), null);
});

test("rejects inconsistent counters", () => {
  assert.throws(() => splitTokenUsage({ inputTokens: 5, cachedInputTokens: 6, outputTokens: 1, reasoningOutputTokens: 0 }), RangeError);
  assert.throws(() => splitTokenUsage({ inputTokens: 1, cachedInputTokens: 0, outputTokens: 1, reasoningOutputTokens: 2 }), RangeError);
  assert.throws(() => splitTokenUsage({ inputTokens: -1, cachedInputTokens: 0, outputTokens: 1, reasoningOutputTokens: 0 }), RangeError);
});

test("formats compact values", () => {
  assert.equal(formatTokens(999), "999");
  assert.equal(formatTokens(1_200), "1.2K");
  assert.equal(formatTokens(8_482_000), "8.48M");
});
