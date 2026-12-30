import test from "node:test";
import assert from "node:assert/strict";
import { scopes, periods, refreshOptions, defaults } from "../src/shared/usage-config.mjs";

test("configuration preserves pre-refactor wire values and UI defaults", () => {
  assert.deepEqual(scopes, ["Session", "Project", "Global"]);
  assert.deepEqual(
    periods.map((p) => [p.label, p.duration, p.buckets]),
    [
      ["1 hour", 3600000, 12],
      ["3 hours", 10800000, 12],
      ["12 hours", 43200000, 18],
      ["24 hours", 86400000, 24],
      ["7 days", 604800000, 24],
      ["30 days", 2592000000, 24],
      ["1 year", 31536000000, 24],
      ["All time", null, 24]
    ]
  );
  assert.deepEqual(
    refreshOptions.map((p) => p.value),
    [5000, 30000, 60000, 300000, 900000, 0]
  );
  assert.deepEqual(defaults, { scope: "Session", period: "12 hours", refresh: 30000 });
});
