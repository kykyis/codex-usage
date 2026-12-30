import test from "node:test";
import assert from "node:assert/strict";
import { formatTokens } from "../src/ui/format.mjs";
test("compact token formatting and rounding boundaries", () => {
  for (const [n, expected] of [
    [0, "0"],
    [999, "999"],
    [1000, "1K"],
    [1005, "1.01K"],
    [1250, "1.25K"],
    [999994, "999.99K"],
    [999995, "1M"],
    [999999, "1M"],
    [1000000, "1M"],
    [999994999, "999.99M"],
    [999995000, "1B"],
    [999999999, "1B"],
    [1010870000, "1.01B"],
    [50000000000, "50B"],
    [999994999999, "999.99B"],
    [999995000000, "1T"],
    [999999999999, "1T"],
    [1250000000000, "1.25T"],
    [Number.MAX_SAFE_INTEGER, "9007.2T"]
  ]) {
    assert.equal(formatTokens(n), expected, String(n));
  }
});
test("invalid or imprecise counts are unavailable", () => {
  for (const n of [NaN, Infinity, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, null, undefined, "1000"]) {
    assert.equal(formatTokens(n), "—");
  }
});
