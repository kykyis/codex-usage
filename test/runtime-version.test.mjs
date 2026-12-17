import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
test("runtime and UI version come from package metadata independent of cwd", () => {
  const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const requests = [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
    { jsonrpc: "2.0", id: 2, method: "resources/read", params: { uri: "ui://codex-usage/probe" } }
  ];
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("../src/server/live-preview.mjs", import.meta.url))],
    { cwd: tmpdir(), input: requests.map(JSON.stringify).join("\n") + "\n", encoding: "utf8", timeout: 10000 }
  );

  assert.equal(result.status, 0, result.stderr);
  const replies = result.stdout.trim().split("\n").map(JSON.parse);

  assert.equal(replies.find((r) => r.id === 1).result.serverInfo.version, version);
  const html = replies.find((r) => r.id === 2).result.contents[0].text;

  assert.ok(
    html.includes(
      'data-version="' + version + '">' + (version === "0.0.0-local" ? "local" : "v" + version) + "</small>"
    )
  );
  assert.ok(html.includes("dataset.version"));
});
