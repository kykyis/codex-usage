import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

test("probe advertises a thread entrypoint and serves only its static resource", () => {
  const calls = [
    ["initialize", { protocolVersion: "2025-11-25" }],
    ["tools/list", {}],
    ["resources/read", { uri: "ui://codex-usage/probe" }],
    ["tools/call", { name: "usage_probe", arguments: {} }],
    ["resources/read", { uri: "file:///etc/passwd" }],
    ["tools/call", { name: "usage_probe", arguments: { path: "/tmp" } }],
    ["tools/call", { name: "usage_probe", arguments: {}, _meta: { threadId: "test-thread" } }],
    ["tools/call", { name: "usage_probe", arguments: {}, _meta: { thread_id: "alternate" } }],
  ];
  const child = spawnSync(process.execPath, ["src/server/poc.mjs"], {
    encoding: "utf8", timeout: 5000,
    input: calls.map(([method, params], id) => JSON.stringify({ jsonrpc: "2.0", id, method, params })).join("\n") + "\n",
  });
  assert.equal(child.status, 0, child.stderr);
  const replies = child.stdout.trim().split("\n").map(JSON.parse);
  assert.equal(replies.length, calls.length);
  assert.equal(replies[0].result.protocolVersion, "2025-11-25");
  assert.deepEqual(replies[1].result.tools[0]._meta["openai/ui"].entrypoints, [{ type: "thread" }]);
  assert.match(replies[2].result.contents[0].text, /ui\/initialize/);
  assert.equal(replies[3].result.content[0].text, "Integration probe ready.");
  assert.equal(replies[4].error.code, -32602);
  assert.equal(replies[5].error.code, -32602);
  assert.deepEqual(replies[3].result.structuredContent, {ok:true,threadId:null});
  assert.equal(replies[6].result.structuredContent.threadId, "test-thread");
  assert.equal(replies[7].result.structuredContent.threadId, "alternate");
});
