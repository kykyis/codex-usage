import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

const html = readFileSync(new URL("../dist/ui/index.html", import.meta.url), "utf8");

function fixture() {
  const nodes = new Map();
  const messages = [];
  const listeners = new Map();
  const storage = new Map([["codex-usage.scope", "Global"], ["codex-usage.refresh", "0"]]);

  function element() {
    return {
      children: [], style: {}, dataset: {}, listeners: new Map(),
      append(...children) { this.children.push(...children); },
      replaceChildren() { this.children = []; },
      cloneNode() { return element(); },
      setAttribute(key, value) { this[key] = value; },
      addEventListener(name, fn) { this.listeners.set(name, fn); },
      querySelector(selector) {
        this.sub ??= new Map();
        if (!this.sub.has(selector)) this.sub.set(selector, element());
        return this.sub.get(selector);
      }
    };
  }

  for (const match of html.matchAll(/id="([^"]+)"/g)) nodes.set(match[1], element());

  for (const match of html.matchAll(/<select id="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)) {
    const node = nodes.get(match[1]);
    node.options = [...match[2].matchAll(/<option value="([^"]+)"( selected)?>([^<]+)<\/option>/g)]
      .map(m => ({ value: m[1], selected: !!m[2], text: m[3] }));
    node.value = (node.options.find(o => o.selected) ?? node.options[0]).value;
    Object.defineProperty(node, "selectedIndex", { get() { return this.options.findIndex(o => o.value === this.value); } });
  }

  nodes.get("version").dataset.version = html.match(/data-version="([^"]+)"/)[1];
  const parent = { postMessage(message) { messages.push(message); } };
  const window = { parent, addEventListener(name, fn) { listeners.set(name, fn); } };
  const document = {
    hidden: false,
    getElementById: id => nodes.get(id),
    createElement: element,
    createElementNS: element,
    createTextNode: text => ({ textContent: text }),
    addEventListener(name, fn) { listeners.set(name, fn); }
  };

  let timer = 0;
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  runInNewContext(script, {
    window, document, URL, console,
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    setTimeout: () => ++timer, clearTimeout() {},
    setInterval: () => ++timer, clearInterval() {}
  });

  function receive(message, source = parent) {
    listeners.get("message")({ source, data: { jsonrpc: "2.0", ...message } });
  }

  return { nodes, messages, storage, receive, window };
}

const tokens = { input: 1000, cached: 2000, output: 300, reasoning: 400, total: 3700 };
const data = {
  available: true, total: tokens, cacheHitRatio: 50, coverage: { complete: true },
  buckets: [{ start: 0, end: 60000, tokens }], updatedAt: 60000,
  agents: [], models: [], context: null
};

test("embedded UI executes handshake, preferences, rendering and filter revision", () => {
  const { nodes, messages, storage, receive } = fixture();
  assert.equal(messages[0].method, "ui/initialize");
  assert.equal(nodes.get("refreshLabel").textContent, "Sleep");

  receive({ id: 1, result: {} }, {});
  assert.equal(messages.length, 1);
  receive({ id: 1, result: {} });
  assert.equal(messages[1].method, "ui/notifications/initialized");
  const request = messages.at(-1);
  assert.equal(request.params.arguments.scope, "Global");
  assert.equal(request.params.arguments.period, "12 hours");

  receive({ id: request.id, result: { structuredContent: data } });
  assert.equal(nodes.get("total").textContent, "3.7K");
  assert.equal(nodes.get("status").dataset.state, "ready");
  assert.equal(nodes.get("chart").children.length, 3);
  const bar = nodes.get("chart").children[0];
  bar.listeners.get("focus")();
  assert.match(nodes.get("chartHint").textContent, /Total:/);

  const scope = nodes.get("scope");
  scope.value = "Session";
  scope.onchange();
  assert.equal(storage.get("codex-usage.scope"), "Session");
  assert.equal(nodes.get("total").textContent, "—");
  const next = messages.at(-1);
  receive({ id: request.id, result: { structuredContent: data } });
  assert.equal(nodes.get("total").textContent, "—");
  receive({ id: next.id, result: { structuredContent: { available: false } } });
  assert.equal(nodes.get("status").dataset.state, "unavailable");
});

test("embedded UI handles host error and retains previous data on refresh failure", () => {
  const failed = fixture();
  failed.receive({ id: 1, error: {} });
  assert.equal(failed.nodes.get("status").dataset.state, "error");

  const { nodes, messages, receive, window } = fixture();
  receive({ id: 1, result: {} });
  receive({ id: messages.at(-1).id, result: { structuredContent: data } });
  window.codexUsage.debug.fullReload();
  assert.equal(messages.at(-1).params.arguments.fullReload, true);
  receive({ id: messages.at(-1).id, error: {} });
  assert.equal(nodes.get("status").dataset.state, "error");
  assert.equal(nodes.get("total").textContent, "3.7K");
});

test("production MCP response renders in the generated UI", () => {
  const home = mkdtempSync(join(tmpdir(), "usage-ui-e2e-"));
  try {
    mkdirSync(join(home, "sessions"));
    mkdirSync(join(home, "archived_sessions"));
    const records = [
      { type: "session_meta", payload: { id: "a", source: "cli" } },
      { type: "turn_context", payload: { model: "<script>unsafe</script>" } },
      { type: "event_msg", timestamp: new Date(Date.now() - 60000).toISOString(),
        payload: { type: "token_count", info: { total_token_usage: {
          input_tokens: 3000, cached_input_tokens: 2000, output_tokens: 700, reasoning_output_tokens: 400
        } } } }
    ];
    writeFileSync(join(home, "sessions", "rollout-a.jsonl"), records.map(JSON.stringify).join("\n") + "\n");

    const ui = fixture();
    ui.receive({ id: 1, result: {} });
    const request = ui.messages.at(-1);
    const child = spawnSync(process.execPath, [fileURLToPath(new URL("../src/server/live-preview.mjs", import.meta.url))], {
      encoding: "utf8", timeout: 10000, input: JSON.stringify(request) + "\n",
      env: { ...process.env, CODEX_HOME: home }
    });
    assert.equal(child.status, 0, child.stderr);
    const reply = JSON.parse(child.stdout.trim());
    assert.equal(reply.result.structuredContent.total.total, 3700);
    ui.receive(reply);
    assert.equal(ui.nodes.get("status").dataset.state, "ready");
    assert.equal(ui.nodes.get("total").textContent, "3.7K");
    assert.equal(ui.nodes.get("chart").children.length, 20);
    assert.equal(ui.nodes.get("models").children[0].children[0].children[0].textContent, "<script>unsafe</script>");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("session context, model warnings and exact chart details survive rendering", () => {
  const ui = fixture();
  ui.nodes.get("scope").value = "Session";
  ui.receive({ id: 1, result: {} });
  const request = ui.messages.at(-1);
  ui.receive({ id: request.id, result: { structuredContent: {
    ...data, context: { used: 12000, capacity: 100000, percent: 12 },
    models: [{ name: "old-model", tokens, share: 100 }],
    agents: [{ name: "main", tokens, share: 100 }],
    outdatedModels: ["old-model"]
  } } });
  assert.equal(ui.nodes.get("context").hidden, false);
  assert.equal(ui.nodes.get("context").querySelector(".fill").style.width, "12%");
  assert.equal(ui.nodes.get("warning").hidden, false);
  assert.equal(ui.nodes.get("models").children[0].children[0].children[0].style.color, "var(--warn)");
  ui.nodes.get("chart").children[0].listeners.get("focus")();
  assert.ok(ui.nodes.get("chartHint").textContent.includes(tokens.total.toLocaleString()));
});
