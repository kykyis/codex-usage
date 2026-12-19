import test from "node:test";
import assert from "node:assert/strict";
import { generatePalette } from "../scripts/palette.mjs";
test("palette is unique, deterministic and prefix stable", () => {
  const colors = generatePalette();

  assert.equal(colors.length, 1000);
  assert.equal(new Set(colors).size, 1000);
  assert.ok(colors.every((c) => /^#[0-9A-F]{6}$/.test(c) && c !== "#FFFFFF" && c !== "#000000"));
  assert.deepEqual(colors.slice(0, 10), [
    "#EF5350",
    "#66BB6A",
    "#42A5F5",
    "#FFCA28",
    "#AB47BC",
    "#26C6DA",
    "#FF7043",
    "#EC407A",
    "#9CCC65",
    "#7986CB"
  ]);
  assert.deepEqual(generatePalette(50), colors.slice(0, 50));
  assert.deepEqual(generatePalette(), colors);
});
