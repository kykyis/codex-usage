import assert from "node:assert/strict";

function median(values) {
  assert.ok(values.length > 0 && values.every(Number.isFinite), "Invalid benchmark samples");
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);

  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function summarize(baseline, candidate, fields) {
  assert.equal(candidate.length, baseline.length);

  return baseline.map((row, index) => {
    const other = candidate[index];

    assert.equal(other.label, row.label);

    const metrics = Object.fromEntries(
      fields.map((field) => {
        const a = median(row.samples.map((sample) => sample[field]));
        const b = median(other.samples.map((sample) => sample[field]));

        assert.ok(Number.isFinite(a) && Number.isFinite(b), field);

        return [field, { baseline: a, candidate: b, changePercent: a > 0 ? ((b - a) / a) * 100 : null }];
      })
    );

    return { label: row.label, metrics };
  });
}

export function collectSamples(runs, labelKey) {
  assert.ok(runs.length > 0 && runs[0].length > 0, "Missing benchmark samples");

  return runs[0].map((row, index) => ({
    label: row[labelKey],
    samples: runs.map((rows) => {
      assert.equal(rows.length, runs[0].length);
      assert.equal(rows[index][labelKey], row[labelKey]);

      return rows[index];
    })
  }));
}

export function summarizeByOrder(samples, labelKey, fields) {
  assert.equal(samples.baseline.length, samples.candidate.length);
  assert.ok(samples.baseline.length >= 2, "Both execution orders are required");

  return [0, 1].map((parity) => {
    const baseline = samples.baseline.filter((_, index) => index % 2 === parity);
    const candidate = samples.candidate.filter((_, index) => index % 2 === parity);

    return {
      first: parity === 0 ? "baseline" : "candidate",
      repetitions: baseline.length,
      summary: summarize(collectSamples(baseline, labelKey), collectSamples(candidate, labelKey), fields)
    };
  });
}
