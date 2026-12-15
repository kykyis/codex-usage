import test from "node:test";
import assert from "node:assert/strict";
import { tokenize } from "../src/ui/execution-format.mjs";
test("highlighting preserves exact source including hostile markup and Unicode",()=>{
 const source='await f("😀 <img>", 42); // comment\nconst x = true;';
 const tokens=tokenize(source);
 assert.equal(tokens.map(t=>t.text).join(""),source);
 assert.ok(tokens.some(t=>t.kind==="string"));
 assert.ok(tokens.some(t=>t.kind==="comment"));
});
