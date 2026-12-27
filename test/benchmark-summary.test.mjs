import test from "node:test";
import assert from "node:assert/strict";
import { collectSamples, summarize, summarizeByOrder } from "../scripts/benchmark-summary.mjs";

test("benchmark summary compares medians rather than outliers", () => {
  const baseline = collectSamples(
    [[{ phase: "cold", time: 10 }], [{ phase: "cold", time: 100 }], [{ phase: "cold", time: 20 }]],
    "phase"
  );
  const candidate = collectSamples(
    [[{ phase: "cold", time: 22 }], [{ phase: "cold", time: 24 }], [{ phase: "cold", time: 1 }]],
    "phase"
  );

  assert.deepEqual(summarize(baseline, candidate, ["time"]), [
    { label: "cold", metrics: { time: { baseline: 20, candidate: 22, changePercent: 10 } } }
  ]);
});

test("benchmark summary rejects mismatched phases", () => {
  assert.throws(() => collectSamples([[{ phase: "cold" }], [{ phase: "warm" }]], "phase"));
});

test("benchmark summary does not divide by zero", () => {
  const baseline = collectSamples([[{ phase: "cold", bytes: 0 }]], "phase");
  const candidate = collectSamples([[{ phase: "cold", bytes: 1 }]], "phase");

  assert.equal(summarize(baseline, candidate, ["bytes"])[0].metrics.bytes.changePercent, null);
});

test("benchmark summary rejects missing and invalid measurements", () => {
  assert.throws(() => collectSamples([], "phase"));
  assert.throws(() => collectSamples([[]], "phase"));
  const baseline = collectSamples([[{ phase: "cold", time: 10 }]], "phase");
  const candidate = collectSamples([[{ phase: "cold", time: NaN }]], "phase");

  assert.throws(() => summarize(baseline, candidate, ["time"]));
});

test("benchmark order summaries separate alternating runs", () => {
  const runs = (times) => times.map((time) => [{ phase: "cold", time }]);
  const samples = { baseline: runs([10, 30, 12, 32]), candidate: runs([30, 10, 32, 12]) };
  const result = summarizeByOrder(samples, "phase", ["time"]);

  assert.deepEqual(
    result.map(({ first, repetitions }) => ({ first, repetitions })),
    [
      { first: "baseline", repetitions: 2 },
      { first: "candidate", repetitions: 2 }
    ]
  );
  assert.equal(result[0].summary[0].metrics.time.baseline, 11);
  assert.equal(result[0].summary[0].metrics.time.candidate, 31);
  assert.equal(result[1].summary[0].metrics.time.baseline, 31);
  assert.equal(result[1].summary[0].metrics.time.candidate, 11);
});

test("benchmark order summaries reject unpaired runs", () => {
  assert.throws(() => summarizeByOrder({ baseline: [[]], candidate: [] }, "phase", ["time"]));
  assert.throws(() => summarizeByOrder({ baseline: [[]], candidate: [[]] }, "phase", ["time"]));
});
