import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

test("actual MCP entrypoint preserves wire contract and rejects invalid requests", () => {
  const request = (id, method, params = {}) => ({ jsonrpc: "2.0", id, method, params });
  const requests = [
    request(1, "initialize"),
    request(2, "tools/list"),
    request(3, "resources/list"),
    request(4, "resources/read", { uri: "file:///etc/passwd" }),
    request(5, "tools/call", { name: "usage_stats", arguments: { scope: "Global", period: "All time", path: "/tmp" } }),
    request(6, "tools/call", { name: "usage_stats", arguments: { scope: "Session", period: "1 hour" } }),
    request(7, "tools/call", { name: "usage_probe", _meta: { thread_id: "abc" } }),
    request(8, "unknown"),
    request(9, "resources/templates/list"),
    request(10, "resources/read", { uri: "ui://codex-usage/probe" }),
    request(11, "tools/call", { name: "usage_probe", arguments: { path: "/tmp" } }),
    request(12, "tools/call", { name: "usage_probe", arguments: {}, _meta: { threadId: "test-thread" } }),
    request(13, "tools/call", { name: "usage_probe", arguments: {} }),
    { jsonrpc: "2.0", method: "notifications/initialized" }
  ];
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("../src/server/live-preview.mjs", import.meta.url))],
    {
      cwd: tmpdir(),
      encoding: "utf8",
      timeout: 10000,
      input: requests.map(JSON.stringify).join("\n") + "\n"
    }
  );

  assert.equal(result.status, 0, result.stderr);
  const replies = result.stdout.trim().split("\n").map(JSON.parse);

  assert.equal(replies.length, 13);
  const reply = (id) => replies.find((r) => r.id === id);

  assert.equal(reply(1).result.protocolVersion, "2025-11-25");
  assert.deepEqual(
    reply(2).result.tools.map((t) => t.name),
    ["usage_probe", "usage_stats", "execution_agents", "execution_events", "execution_detail"]
  );
  assert.ok(reply(2).result.tools.every((t) => t._meta.ui.visibility.includes("app")));
  assert.equal(reply(3).result.resources[0].uri, "ui://codex-usage/probe");
  assert.equal(reply(4).error.code, -32602);
  assert.equal(reply(5).error.code, -32602);
  assert.deepEqual(reply(6).result.structuredContent, { available: false });
  assert.deepEqual(reply(7).result.structuredContent, { ok: true, threadId: "abc" });
  assert.equal(reply(8).error.code, -32601);
  assert.deepEqual(reply(9).result.resourceTemplates, []);
  assert.deepEqual(reply(2).result.tools[0]._meta["openai/ui"].entrypoints, [{ type: "thread" }]);
  assert.equal(reply(11).error.code, -32602);
  assert.deepEqual(reply(12).result.structuredContent, { ok: true, threadId: "test-thread" });
  assert.deepEqual(reply(13).result.structuredContent, { ok: true, threadId: null });
  assert.match(reply(10).result.contents[0].text, /<!doctype html>/);
});
