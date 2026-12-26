import test from "node:test";
import assert from "node:assert/strict";
import { parseVersion, assertIncrease, buildVersion } from "../scripts/release-version.mjs";
test("release channels and monotonic versions", () => {
  assert.equal(parseVersion("1.3.0-rc.1").channel, "preview");
  assert.equal(parseVersion("1.3.0").channel, "release");

  for (const v of ["1.3.0-RC", "1.3.0-rc.0", "1.3.0-rc.01", "1.3.0-beta.1"]) {
    assert.throws(() => parseVersion(v));
  }

  assert.doesNotThrow(() => assertIncrease("1.3.0-rc.10", "1.3.0-rc.2"));
  assert.doesNotThrow(() => assertIncrease("1.4.0-rc.1", "1.3.0-rc.10"));
  assert.doesNotThrow(() => assertIncrease("1.3.0", "1.2.1"));

  for (const [a, b] of [
    ["1.3.0-rc.1", "1.3.0-rc.2"],
    ["1.3.0", "1.3.0"],
    ["1.2.0", "1.3.0"],
    ["1.3.0", "1.3.0-rc.1"]
  ]) {
    assert.throws(() => assertIncrease(a, b));
  }
});

test("build version is local or explicitly supplied release", () => {
  assert.equal(buildVersion("0.0.0-local"), process.env.RELEASE_VERSION ?? "0.0.0-local");
  assert.equal(buildVersion("0.0.0-local", "1.3.0-rc.1"), "1.3.0-rc.1");
  assert.equal(buildVersion("0.0.0-local", "1.3.0"), "1.3.0");
  assert.throws(() => buildVersion("0.0.0-local", "0.0.0-local"));
});
