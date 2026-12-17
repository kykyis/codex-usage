import test from "node:test";
import assert from "node:assert/strict";
import { tokenize, diffTokens, formatScript } from "../src/ui/execution-format.mjs";
test("highlighting preserves exact source including hostile markup and Unicode", () => {
  const source = 'await f("😀 <img>", 42); // comment\nconst x = true;';
  const tokens = tokenize(source);

  assert.equal(tokens.map((t) => t.text).join(""), source);
  assert.ok(tokens.some((t) => t.kind === "string"));
  assert.ok(tokens.some((t) => t.kind === "comment"));
});

test("diff highlighting preserves exact text and distinguishes headers", () => {
  const source = "--- a/file\n+++ b/file\n@@ -1 +1 @@\n-old\n+new";
  const tokens = diffTokens(source);

  assert.equal(tokens.map((t) => t.text).join(""), source);
  assert.deepEqual(
    tokens.map((t) => t.kind),
    ["diff-header", "diff-header", "diff-header", "diff-remove", "diff-add"]
  );
});

test("script layout preserves quoted punctuation and skips ambiguous syntax", () => {
  assert.equal(formatScript('await f("a,b", 2);text("x");'), 'await f("a,b",\n   2);\ntext("x");');

  for (const source of ["f(/a,b/);", "f(`a,b`);", 'f("a,b");\ntext(1);', "f(1,2"]) {
    assert.equal(formatScript(source), source);
  }
});
