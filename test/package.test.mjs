import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";

test("marketplace resolves installed plugin and MCP launch file", () => {
  const market = JSON.parse(readFileSync(".agents/plugins/marketplace.json", "utf8"));
  assert.equal(market.plugins.length, 1);
  const pluginDir = market.plugins[0].source.path;
  assert.equal(pluginDir, "./plugins/codex-usage");
  const manifest = JSON.parse(readFileSync(pluginDir + "/.codex-plugin/plugin.json", "utf8"));
  const mcp = JSON.parse(readFileSync(pluginDir + "/" + manifest.mcpServers, "utf8"));
  const config = mcp.mcpServers["codex-usage"];
  assert.equal(config.cwd, ".");
  assert.equal(config.command, "node");
  assert.deepEqual(config.args, ["./dist/server.mjs"]);
  assert.ok(existsSync(pluginDir + "/dist/server.mjs"));
  assert.equal(manifest.interface.displayName, "Usage");
});

test("packaged server advertises thread UI from its published path", () => {
  const req = [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
    { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
    { jsonrpc: "2.0", id: 3, method: "resources/read", params: { uri: "ui://codex-usage/probe" } },
  ];
  const child = spawnSync(process.execPath, ["./dist/server.mjs"], {
    cwd: "plugins/codex-usage", encoding: "utf8", timeout: 5000,
    input: req.map(x => JSON.stringify(x)).join("\n") + "\n",
  });
  assert.equal(child.status, 0, child.stderr);
  const response = child.stdout.trim().split("\n").map(JSON.parse);
  assert.equal(response[0].result.serverInfo.name, "codex-usage-probe");
  assert.deepEqual(response[1].result.tools[0]._meta["openai/ui"].entrypoints, [{ type: "thread" }]);
  assert.match(response[2].result.contents[0].text, /Integration probe loaded/);
});
