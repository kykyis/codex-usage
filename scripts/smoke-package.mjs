import assert from "node:assert/strict";
import { Script } from "node:vm";
import { readFileSync, mkdtempSync, cpSync, rmSync, existsSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
const source = resolve(process.argv[2] ?? "release-package");
const tmp = mkdtempSync(join(tmpdir(), "codex-usage-package-"));

try {
  cpSync(source, join(tmp, "package"), { recursive: true });
  const root = join(tmp, "package");
  const read = (p) => JSON.parse(readFileSync(p, "utf8"));
  const market = read(join(root, ".agents/plugins/marketplace.json"));
  const plugin = join(root, market.plugins[0].source.path);
  const manifest = read(join(plugin, ".codex-plugin/plugin.json"));

  for (const path of [
    "src/ui",
    "src/server/poc.mjs",
    "src/server/usage-pipeline.mjs",
    "node_modules",
    "test",
    "src/core"
  ]) {
    assert.equal(existsSync(join(plugin, path)), false, "Unexpected packaged path: " + path);
  }

  assert.ok(readdirSync(join(plugin, "dist/ui")).includes("index.html"));
  const pkg = read(join(plugin, "package.json"));
  const metadata = read(join(root, "release-metadata.json"));

  assert.equal(manifest.version, pkg.version);
  assert.equal(metadata.version, pkg.version);

  if (process.env.RELEASE_VERSION !== undefined) {
    assert.equal(pkg.version, process.env.RELEASE_VERSION);
  }

  assert.match(metadata.sourceSha, /^[a-f0-9]{40}$/);
  const config = read(join(plugin, manifest.mcpServers)).mcpServers["codex-usage"];

  assert.equal(config.command, "node");
  const req = [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
    { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
    { jsonrpc: "2.0", id: 3, method: "resources/read", params: { uri: "ui://codex-usage/probe" } }
  ];

  req.push({
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: { name: "usage_stats", arguments: { scope: "Global", period: "All time", debug: true } }
  });
  req.push({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "execution_events", arguments: {} } });
  const child = spawnSync(process.execPath, config.args, {
    cwd: join(plugin, config.cwd),
    encoding: "utf8",
    timeout: 10000,
    input: req.map(JSON.stringify).join("\n") + "\n",
    env: { ...process.env, CODEX_HOME: join(tmp, "empty") }
  });

  assert.equal(child.status, 0, child.stderr);
  const replies = child.stdout.trim().split("\n").map(JSON.parse);

  assert.equal(replies.find((x) => x.id === 1).result.serverInfo.version, pkg.version);

  for (const name of ["usage_stats", "execution_agents", "execution_events", "execution_detail"]) {
    assert.ok(replies.find((x) => x.id === 2).result.tools.some((t) => t.name === name));
  }

  assert.equal(replies.find((x) => x.id === 5).result.structuredContent.available, false);
  assert.ok(replies.find((x) => x.id === 3).result.contents[0].text.includes('data-version="' + pkg.version + '"'));
  const html = replies.find((x) => x.id === 3).result.contents[0].text;
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];

  assert.ok(script);
  new Script(script);
  assert.equal(html, readFileSync(join(plugin, "dist/ui/index.html"), "utf8"));
  assert.doesNotMatch(html, /<(?:script|link)\b[^>]*(?:src|href)=/i);
  assert.doesNotMatch(html, /__DISPLAY_VERSION__|__VERSION__|<!-- (?:SCOPE|PERIOD|REFRESH)_OPTIONS -->/);
  assert.ok(script.includes("function createPolling"));
  const stats = replies.find((x) => x.id === 4).result.structuredContent;

  assert.equal(stats.debug.lifecycle.collectorGeneration, 1);
  assert.equal(stats.debug.lifecycle.cacheState, "warm");
  assert.ok(Number.isInteger(stats.debug.lifecycle.pid));
  console.log("Packaged runtime smoke test passed");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
