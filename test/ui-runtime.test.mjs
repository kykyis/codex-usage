import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

const html = readFileSync(new URL("../dist/ui/index.html", import.meta.url), "utf8");

function createElementFactory(scrollTargets) {
  function element() {
    return {
      children: [],
      style: {},
      dataset: {},
      listeners: new Map(),
      contains(target) {
        return target === this || this.children.some((child) => child.contains?.(target));
      },
      getBoundingClientRect() {
        return { left: 20, right: 170, top: 200, bottom: 220, width: 150, height: 50 };
      },
      parentNode: null,
      remove() {
        if (this.parentNode) {
          const siblings = this.parentNode.children;

          const index = siblings.indexOf(this);

          assert.ok(index >= 0, "Node must belong to its parent");
          siblings.splice(index, 1);
          this.parentNode = null;
        }
      },
      append(...children) {
        for (const child of children) {
          this.insertBefore(typeof child === "string" ? { ...element(), textContent: child } : child, null);
        }
      },
      insertBefore(child, anchor) {
        if (child === anchor) {
          return;
        }

        if (child.fragment) {
          for (const node of [...child.children]) {
            this.insertBefore(node, anchor);
          }

          return;
        }

        child.remove?.();
        const index = anchor == null ? this.children.length : this.children.indexOf(anchor);

        assert.ok(index >= 0, "Anchor must belong to parent");
        this.children.splice(index, 0, child);
        child.parentNode = this;
      },
      replaceChildren(...children) {
        for (const child of this.children) {
          child.parentNode = null;
        }

        this.children = [];
        this.append(...children);
      },
      cloneNode() {
        return element();
      },
      setAttribute(key, value) {
        this[key] = value;
      },
      addEventListener(name, fn) {
        this.listeners.set(name, fn);
      },
      scrollIntoView() {
        scrollTargets.push(this);
      },
      animate() {
        this.highlighted = true;
      },
      ...createElementQueries(element)
    };
  }

  return element;
}

function createElementQueries(element) {
  return {
    querySelectorAll(selector) {
      const key = selector === "[data-event-id]" ? "eventId" : selector === "[data-script-id]" ? "scriptId" : null;

      return this.children.flatMap((child) => [
        ...(key && child.dataset?.[key] != null ? [child] : []),
        ...(child.querySelectorAll?.(selector) ?? [])
      ]);
    },
    querySelector(selector) {
      this.sub ??= new Map();

      if (!this.sub.has(selector)) {
        this.sub.set(selector, element());
      }

      return this.sub.get(selector);
    }
  };
}

function populateNodes(nodes, element) {
  for (const match of html.matchAll(/id="([^"]+)"/g)) {
    nodes.set(match[1], element());
  }

  for (const match of html.matchAll(/<select id="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)) {
    const node = nodes.get(match[1]);

    node.options = [...match[2].matchAll(/<option value="([^"]+)"( selected)?>([^<]+)<\/option>/g)].map((m) => ({
      value: m[1],
      selected: !!m[2],
      text: m[3]
    }));
    node.value = (node.options.find((o) => o.selected) ?? node.options[0])?.value ?? "";
    Object.defineProperty(node, "selectedIndex", {
      get() {
        return this.options.findIndex((o) => o.value === this.value);
      }
    });
  }

  nodes.get("version").dataset.version = html.match(/data-version="([^"]+)"/)[1];
}

function fixture() {
  const nodes = new Map();
  const messages = [];
  const scrollTargets = [];
  const listeners = new Map();
  const storage = new Map([
    ["codex-usage.scope", "Global"],
    ["codex-usage.refresh", "0"]
  ]);

  const element = createElementFactory(scrollTargets);

  populateNodes(nodes, element);
  const parent = {
    postMessage(message) {
      messages.push(message);
    }
  };
  const window = {
    parent,
    requestAnimationFrame(fn) {
      fn();
    },
    addEventListener(name, fn) {
      listeners.set(name, fn);
    }
  };
  const document = {
    hidden: false,
    documentElement: { clientWidth: 320, clientHeight: 600 },
    getElementById: (id) => nodes.get(id),
    createElement: element,
    createDocumentFragment: () => ({ ...element(), fragment: true }),
    createElementNS: element,
    createTextNode: (text) => ({ ...element(), textContent: text }),
    addEventListener(name, fn) {
      const previous = listeners.get(name);

      listeners.set(
        name,
        previous
          ? (...args) => {
              previous(...args);
              fn(...args);
            }
          : fn
      );
    }
  };

  let timer = 0;
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

  runInNewContext(script, {
    window,
    document,
    URL,
    console,
    localStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    setTimeout: () => ++timer,
    clearTimeout() {},
    setInterval: () => ++timer,
    clearInterval() {}
  });

  function receive(message, source = parent) {
    listeners.get("message")({ source, data: { jsonrpc: "2.0", ...message } });
  }

  return { nodes, messages, storage, receive, window, listeners, scrollTargets };
}

const tokens = { input: 1000, cached: 2000, output: 300, reasoning: 400, total: 3700 };
const data = {
  available: true,
  total: tokens,
  cacheHitRatio: 50,
  coverage: { complete: true },
  buckets: [{ start: 0, end: 60000, tokens }],
  updatedAt: 60000,
  agents: [],
  models: [],
  context: null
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
  assert.equal(nodes.get("tooltip").hidden, false);
  assert.equal(nodes.get("tooltip").children.at(-1).children[0].textContent, "Total");
  assert.equal(nodes.has("chartHint"), false);
  assert.equal(nodes.get("legend").children.length, 4);
  assert.equal(nodes.get("legend").children[0].children[1].textContent, "Input");
  bar.listeners.get("blur")();
  assert.equal(nodes.get("tooltip").hidden, true);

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
  const home = mkdtempSync(join(realpathSync(tmpdir()), "usage-ui-e2e-"));

  try {
    mkdirSync(join(home, "sessions"));
    mkdirSync(join(home, "archived_sessions"));
    const records = [
      { type: "session_meta", payload: { id: "a", source: "cli" } },
      { type: "turn_context", payload: { model: "<script>unsafe</script>" } },
      {
        type: "event_msg",
        timestamp: new Date(Date.now() - 60000).toISOString(),
        payload: {
          type: "token_count",
          info: {
            total_token_usage: {
              input_tokens: 3000,
              cached_input_tokens: 2000,
              output_tokens: 700,
              reasoning_output_tokens: 400
            }
          }
        }
      }
    ];

    writeFileSync(join(home, "sessions", "rollout-a.jsonl"), records.map(JSON.stringify).join("\n") + "\n");

    const ui = fixture();

    ui.receive({ id: 1, result: {} });
    const request = ui.messages.at(-1);
    const child = spawnSync(
      process.execPath,
      [fileURLToPath(new URL("../src/server/live-preview.mjs", import.meta.url))],
      {
        encoding: "utf8",
        timeout: 10000,
        input: JSON.stringify(request) + "\n",
        env: { ...process.env, CODEX_HOME: home }
      }
    );

    assert.equal(child.status, 0, child.stderr);
    const reply = JSON.parse(child.stdout.trim());

    assert.equal(reply.result.structuredContent.total.total, 3700);
    ui.receive(reply);
    assert.equal(ui.nodes.get("status").dataset.state, "ready");
    assert.equal(ui.nodes.get("total").textContent, "3.7K");
    assert.ok([20, 21].includes(ui.nodes.get("chart").children.length));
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

  ui.receive({
    id: request.id,
    result: {
      structuredContent: {
        ...data,
        context: { used: 12000, capacity: 100000, percent: 12 },
        models: [{ name: "old-model", tokens, share: 100 }],
        agents: [{ name: "main", tokens, share: 100 }],
        outdatedModels: ["old-model"]
      }
    }
  });
  assert.equal(ui.nodes.get("context").hidden, false);
  assert.equal(ui.nodes.get("context").querySelector(".fill").style.width, "12%");
  assert.equal(ui.nodes.get("warning").hidden, false);
  assert.equal(ui.nodes.get("models").children[0].children[0].children[0].style.color, "var(--warn)");
  ui.nodes.get("chart").children[0].listeners.get("focus")();
  assert.equal(ui.nodes.get("tooltip").children.at(-1).children[1].textContent, tokens.total.toLocaleString());
});

test("polished labels and metric tooltip lifecycle preserve original data", () => {
  const ui = fixture();

  ui.receive({ id: 1, result: {} });
  ui.receive({
    id: ui.messages.at(-1).id,
    result: {
      structuredContent: {
        ...data,
        agents: [
          { name: "Subagent (unspecified)", tokens, share: 50 },
          { name: "guardian", tokens, share: 50 }
        ],
        models: [{ name: "Subagent (unspecified)", tokens, share: 100 }]
      }
    }
  });
  const label = (id, index) => ui.nodes.get(id).children[index].children[0].children[0].textContent;

  assert.equal(label("agents", 0), "Subagent");
  assert.equal(label("agents", 1), "guardian");
  assert.equal(label("models", 0), "Subagent (unspecified)");

  for (const [index, description] of [
    [0, "Input tokens excluding cached tokens."],
    [2, "Output tokens excluding reasoning tokens."]
  ]) {
    const info = ui.nodes.get("metrics").children[index].children[0].children.at(-1);

    info.listeners.get("mouseenter")();
    assert.equal(ui.nodes.get("tooltip").children[0].textContent, description);
    info.listeners.get("mouseleave")();
    assert.equal(ui.nodes.get("tooltip").hidden, true);
  }

  ui.nodes.get("chart").children[0].listeners.get("focus")();
  ui.nodes.get("scope").value = "Session";
  ui.nodes.get("scope").onchange();
  assert.equal(ui.nodes.get("tooltip").hidden, true);
});

test("chart tooltip follows pointer and pins until toggled or escaped", () => {
  const ui = fixture();

  ui.receive({ id: 1, result: {} });
  ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent: data } });
  const bar = ui.nodes.get("chart").children[0];
  const tip = ui.nodes.get("tooltip");

  bar.listeners.get("mouseenter")({ clientX: 30, clientY: 100 });
  assert.equal(tip.style.left, "8px");
  assert.equal(tip.style.top, "46px");
  bar.listeners.get("mousemove")({ clientX: 40, clientY: 110 });
  assert.equal(tip.style.left, "8px");
  assert.equal(tip.style.top, "56px");
  bar.listeners.get("click")();
  assert.equal(bar["data-pinned"], "true");
  const top = tip.style.top;

  bar.listeners.get("mousemove")({ clientX: 90, clientY: 150 });
  bar.listeners.get("mouseleave")();
  assert.equal(tip.style.top, top);
  assert.equal(tip.hidden, false);
  bar.listeners.get("keydown")({ key: "Escape" });
  assert.equal(tip.hidden, true);
  assert.equal(bar["data-pinned"], "false");
});

test("pinned chart slot survives refresh and dismisses on outside click", () => {
  const ui = fixture();

  ui.receive({ id: 1, result: {} });
  ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent: data } });
  const chart = ui.nodes.get("chart");

  chart.children[0].listeners.get("click")();
  ui.window.codexUsage.debug.fullReload();
  ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent: data } });
  assert.equal(chart.children[0]["data-pinned"], "true");
  assert.equal(ui.nodes.get("tooltip").hidden, false);
  ui.listeners.get("click")({ target: chart.children[0] });
  assert.equal(ui.nodes.get("tooltip").hidden, false);
  ui.listeners.get("click")({ target: ui.nodes.get("total") });
  assert.equal(ui.nodes.get("tooltip").hidden, true);
});

test("tooltip scroll and resize lifecycle tracks pinned anchor and hides hover", () => {
  const ui = fixture();

  ui.receive({ id: 1, result: {} });
  ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent: data } });
  const bar = ui.nodes.get("chart").children[0];
  const tip = ui.nodes.get("tooltip");

  bar.listeners.get("mouseenter")({ clientX: 160, clientY: 100 });
  assert.equal(tip.style.left, "85px");
  ui.listeners.get("scroll")();
  assert.equal(tip.hidden, true);
  const info = ui.nodes.get("metrics").children[0].children[0].children.at(-1);

  info.listeners.get("mouseenter")({ clientX: 310, clientY: 20 });
  assert.equal(tip.style.left, "162px");
  assert.equal(tip.style.top, "24px");
  ui.listeners.get("resize")();
  assert.equal(tip.hidden, true);
  bar.listeners.get("click")();
  bar.getBoundingClientRect = () => ({ left: 20, right: 170, top: 300, bottom: 320 });
  ui.listeners.get("scroll")();
  assert.equal(tip.style.top, "246px");
  bar.getBoundingClientRect = () => ({ left: 20, right: 170, top: -50, bottom: -30 });
  ui.listeners.get("scroll")();
  assert.equal(tip.hidden, true);
  assert.equal(bar["data-pinned"], "true");
  bar.getBoundingClientRect = () => ({ left: 20, right: 170, top: 100, bottom: 120 });
  ui.listeners.get("scroll")();
  assert.equal(tip.hidden, false);
  assert.equal(tip.style.top, "46px");
});

test("chart modes use ranked colors and switch without requesting usage", () => {
  const ui = fixture();

  ui.receive({ id: 1, result: {} });
  ui.receive({
    id: ui.messages.at(-1).id,
    result: {
      structuredContent: {
        ...data,
        buckets: [
          {
            ...data.buckets[0],
            models: [
              ["B", 700],
              ["A", 3000]
            ],
            agents: [["Main", 3700]]
          }
        ],
        models: [
          { name: "B", tokens: { total: 700 }, share: 19 },
          { name: "A", tokens: { total: 3000 }, share: 81 }
        ],
        agents: [{ name: "Main", tokens, share: 100 }]
      }
    }
  });
  const count = ui.messages.length;
  const mode = ui.nodes.get("chartMode");
  const chart = ui.nodes.get("chart");

  mode.value = "models";
  mode.onchange();
  assert.equal(ui.messages.length, count);
  assert.equal(ui.storage.get("codex-usage.chartMode"), "models");
  assert.equal(chart.children[0].children[0].fill, "#EF5350");
  assert.equal(chart.children[0].children[1].fill, "#66BB6A");
  assert.equal(ui.nodes.get("legend").children[0].children[0].style.background, "#EF5350");
  assert.equal(ui.nodes.get("legend").children[0].children[1].textContent, "A");
  chart.children[0].listeners.get("focus")();
  assert.equal(ui.nodes.get("tooltip").children[1].children[0].children[0].style.background, "#EF5350");
  mode.value = "agents";
  mode.onchange();
  assert.equal(chart.children[0].children.length, 1);
  assert.equal(chart.children[0].children[0].fill, "#EF5350");
  mode.value = "tokens";
  mode.onchange();
  assert.equal(chart.children[0].children[0].fill, "#60A5FA");
  assert.equal(ui.messages.length, count);
});

test("Execution tab uses shared transport and renders a flat event list", () => {
  const ui = fixture();

  ui.receive({ id: 1, result: {} });
  ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent: data } });
  ui.nodes.get("executionTab").onclick();
  let req = ui.messages.at(-1);

  assert.equal(req.params.name, "execution_agents");
  ui.receive({
    id: req.id,
    result: { structuredContent: { available: true, agents: [{ id: "root", role: "Root" }] } }
  });
  req = ui.messages.at(-1);
  assert.equal(req.params.name, "execution_events");
  ui.receive({
    id: req.id,
    result: {
      structuredContent: {
        available: true,
        generation: "g",
        events: [
          { id: "1", title: "Grouped tool call" },
          { id: "2", title: "Group output", outputChars: 3 }
        ],
        nextBefore: null
      }
    }
  });
  const rows = ui.nodes.get("executionRows").children.filter((el) => el.ontoggle);

  assert.equal(rows.length, 2);
  assert.equal(rows[0].dataset.eventId, "2");
  assert.match(rows[0].children[0].children[1].children.map((node) => node.textContent).join(" "), /3 chars/);
  rows[0].open = true;
  rows[0].ontoggle();
  req = ui.messages.at(-1);
  assert.equal(req.params.name, "execution_detail");
  ui.receive({
    id: req.id,
    result: {
      structuredContent: { available: true, event: { id: "2", text: "<script>unsafe</script>" }, nextOffset: null }
    }
  });
  assert.equal(
    ui.nodes.get("executionRows").children.find((el) => el.dataset.eventId === "2").children[1].children[1].textContent,
    "<script>unsafe</script>"
  );
  ui.nodes.get("usageTab").onclick();
  assert.equal(ui.messages.at(-1).params.name, "usage_stats");
});

test("Execution detail failure retries and tab exit discards late responses", () => {
  const ui = fixture();
  const reply = (structuredContent) => ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent } });

  ui.receive({ id: 1, result: {} });
  reply(data);
  ui.nodes.get("executionTab").onclick();
  reply({ available: true, agents: [{ id: "root", role: "Root" }] });
  reply({ available: true, generation: "g", lineage: "l", events: [{ id: "1", title: "Output" }], nextBefore: null });
  const list = ui.nodes.get("executionRows");

  list.children.find((el) => el.ontoggle).open = true;
  list.children.find((el) => el.ontoggle).ontoggle();
  reply({ available: false });
  assert.equal(list.children.find((el) => el.ontoggle).children[1].children[1].textContent, "Detail unavailable");
  assert.equal(list.children.find((el) => el.ontoggle).children[2].textContent, "Retry");
  list.children.find((el) => el.ontoggle).children[2].onclick();
  assert.equal(ui.messages.at(-1).params.name, "execution_detail");
  assert.equal(ui.messages.at(-1).params.arguments.offset, 0);
  reply({ available: true, event: { id: "1", text: "first" }, nextOffset: 5 });
  list.children.find((el) => el.ontoggle).children[2].onclick();
  reply({ available: false });
  list.children.find((el) => el.ontoggle).children[2].onclick();
  const pending = ui.messages.at(-1);

  assert.equal(pending.params.arguments.offset, 5);
  ui.nodes.get("usageTab").onclick();
  assert.equal(list.children.length, 0);
  ui.receive({
    id: pending.id,
    result: { structuredContent: { available: true, event: { id: "1", text: "late" }, nextOffset: null } }
  });
  assert.equal(list.children.length, 0);
  assert.equal(ui.messages.at(-1).params.name, "usage_stats");
});

test("Grouped cell loads children before independently expanded script detail", () => {
  const ui = fixture();
  const reply = (structuredContent) => ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent } });

  ui.receive({ id: 1, result: {} });
  reply(data);
  ui.nodes.get("executionTab").onclick();
  reply({ available: true, agents: [{ id: "root", role: "Root" }] });
  reply({
    available: true,
    generation: "g",
    lineage: "l",
    events: [{ id: "1", kind: "call", title: "Grouped tool call", group: { childCount: 1, state: "completed" } }],
    nextBefore: null
  });
  const list = ui.nodes.get("executionRows");
  let cell = list.children.find((el) => el.dataset.eventId === "1");

  cell.open = true;
  cell.ontoggle();
  assert.equal(ui.messages.at(-1).params.name, "execution_events");
  assert.equal(ui.messages.at(-1).params.arguments.parentId, "1");
  reply({
    available: true,
    generation: "g",
    events: [{ id: "2", kind: "call_output", title: "Group output", outputChars: 0 }],
    nextBefore: null
  });
  cell = list.children.find((el) => el.dataset.eventId === "1");
  const script = cell.children.at(-1).children[0];

  assert.equal(script.open, false);
  assert.equal(script.dataset.scriptId, "1");
  script.open = true;
  script.ontoggle();
  assert.equal(ui.messages.at(-1).params.name, "execution_detail");
  assert.equal(ui.messages.at(-1).params.arguments.eventId, "1");
});

test("known empty output is not expandable; arguments and unknown content remain accessible", () => {
  const ui = fixture();
  const reply = (structuredContent) => ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent } });

  ui.receive({ id: 1, result: {} });
  reply(data);
  ui.nodes.get("executionTab").onclick();
  reply({ available: true, agents: [{ id: "root", role: "Root" }] });
  reply({
    available: true,
    generation: "g",
    lineage: "l",
    events: [
      { id: "1", kind: "call_output", outputChars: 0, hasArguments: false },
      { id: "2", kind: "shell", outputChars: 0, hasArguments: true },
      { id: "3", kind: "call_output", outputChars: null, hasArguments: false }
    ],
    nextBefore: null
  });
  const rows = ui.nodes.get("executionRows").children;

  assert.equal(rows.find((e) => e.dataset.eventId === "1").ontoggle, undefined);
  assert.equal(typeof rows.find((e) => e.dataset.eventId === "2").ontoggle, "function");
  assert.equal(typeof rows.find((e) => e.dataset.eventId === "3").ontoggle, "function");
});

test("Grouped refresh restores loaded root depth using fresh generation pages", () => {
  const ui = fixture();
  const reply = (structuredContent) => ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent } });

  ui.receive({ id: 1, result: {} });
  reply(data);
  ui.nodes.get("executionTab").onclick();
  reply({ available: true, agents: [{ id: "root", role: "Root" }] });
  const event = (id) => ({ id, kind: "shell" });

  reply({
    available: true,
    generation: "g1",
    lineage: "g1",
    sourceLineage: "s",
    events: [event("2")],
    nextBefore: 1,
    total: 2
  });
  ui.nodes.get("executionOlderBottom").onclick();
  reply({
    available: true,
    generation: "g1",
    lineage: "g1",
    sourceLineage: "s",
    events: [event("1")],
    nextBefore: null,
    total: 2
  });
  ui.nodes.get("executionRefresh").onclick();
  reply({
    available: true,
    generation: "g2",
    lineage: "g2",
    sourceLineage: "s",
    events: [event("3")],
    nextBefore: 2,
    total: 3
  });
  assert.equal(ui.messages.at(-1).params.arguments.generation, "g2");
  assert.equal(ui.messages.at(-1).params.arguments.before, 2);
  reply({
    available: true,
    generation: "g2",
    lineage: "g2",
    sourceLineage: "s",
    events: [event("2")],
    nextBefore: 1,
    total: 3
  });
  assert.deepEqual(
    Array.from(
      ui.nodes.get("executionRows").children.filter((e) => e.dataset.eventId),
      (e) => e.dataset.eventId
    ),
    ["3", "2"]
  );
});

test("Grouped refresh restores child depth and discards stale child projection", () => {
  const ui = fixture();
  const reply = (structuredContent) => ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent } });

  ui.receive({ id: 1, result: {} });
  reply(data);
  ui.nodes.get("executionTab").onclick();
  reply({ available: true, agents: [{ id: "root", role: "Root" }] });
  const group = { id: "1", kind: "call", title: "Grouped tool call", group: { childCount: 3, state: "completed" } };
  const child = (id) => ({ id, kind: "shell" });
  const root = (g) => ({
    available: true,
    generation: g,
    lineage: g,
    sourceLineage: "s",
    events: [group],
    nextBefore: null,
    total: 1
  });
  const page = (g, id, before) => ({ available: true, generation: g, events: [child(id)], nextBefore: before });

  reply(root("g1"));
  const cell = () => ui.nodes.get("executionRows").children.find((e) => e.dataset.eventId === "1");

  cell().open = true;
  cell().ontoggle();
  reply(page("g1", "3", 1));
  cell().children[1].children[0].children[0].onclick();
  reply(page("g1", "2", null));
  ui.nodes.get("executionRefresh").onclick();
  reply(root("g2"));
  assert.equal(ui.messages.at(-1).params.arguments.parentId, "1");
  reply(page("g2", "4", 2));
  assert.equal(ui.messages.at(-1).params.arguments.before, 2);
  reply(page("g2", "3", 1));
  assert.deepEqual(
    Array.from(
      cell()
        .children.at(-1)
        .children.filter((e) => e.dataset.eventId),
      (e) => e.dataset.eventId
    ),
    ["3", "4"]
  );
});

test("Grouped restore restarts on stale page and never merges previous generations", () => {
  const ui = fixture();
  const reply = (structuredContent) => ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent } });

  ui.receive({ id: 1, result: {} });
  reply(data);
  ui.nodes.get("executionTab").onclick();
  reply({ available: true, agents: [{ id: "root", role: "Root" }] });
  const page = (g, id, before) => ({
    available: true,
    generation: g,
    lineage: g,
    sourceLineage: "s",
    events: [{ id, kind: "shell" }],
    nextBefore: before,
    total: 3
  });

  reply(page("g1", "2", 1));
  ui.nodes.get("executionOlderBottom").onclick();
  reply(page("g1", "1", null));
  ui.nodes.get("executionRefresh").onclick();
  reply(page("g2", "3", 2));
  assert.equal(ui.messages.at(-1).params.arguments.generation, "g2");
  reply({ available: false, stale: true });
  assert.equal(ui.messages.at(-1).params.arguments.generation, undefined);
  assert.equal(ui.messages.at(-1).params.arguments.before, undefined);
  reply(page("g3", "4", 3));
  assert.equal(ui.messages.at(-1).params.arguments.generation, "g3");
  reply(page("g3", "3", 2));
  assert.deepEqual(
    Array.from(
      ui.nodes.get("executionRows").children.filter((e) => e.dataset.eventId),
      (e) => e.dataset.eventId
    ),
    ["4", "3"]
  );
});

test("cell aggregates and leaf dropdowns navigate without fetching script details", () => {
  const ui = fixture();
  const reply = (structuredContent) => ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent } });

  ui.receive({ id: 1, result: {} });
  reply(data);
  ui.nodes.get("executionTab").onclick();
  reply({ available: true, agents: [{ id: "root", role: "Root" }] });
  const cell = {
    id: "cell",
    kind: "call",
    group: { childCount: 1, state: "completed", referenceCount: 2 },
    processReferences: [
      { processId: "45688", eventId: "shell" },
      { processId: "123", eventId: "other" }
    ]
  };
  const shell = {
    id: "shell",
    kind: "shell",
    processId: "45688",
    exitCode: 0,
    relation: "inferred_cell",
    processBackReferences: [{ eventId: "cell" }]
  };

  reply({ available: true, generation: "g", lineage: "l", events: [cell, shell], nextBefore: null });
  const row = (id) => ui.nodes.get("executionRows").children.find((el) => el.dataset.eventId === id);

  assert.equal(row("cell").open, false);
  assert.equal(row("cell").children[0].children[2].children.at(-1).textContent, "2 references");
  assert.deepEqual(
    row("shell").children[0].children[1].children.map((node) => node.textContent),
    ["PID: 45688", "Exit code: 0"]
  );
  assert.doesNotMatch(
    row("shell")
      .children[0].children[1].children.map((node) => node.textContent)
      .join(" "),
    /Relation/
  );
  const forward = row("cell").children.at(-1).children[0].children[0].children[2].children[0].children[0];
  const reverse = row("shell").children[0].children[2].children[0].children[0];

  assert.match(forward.children[0].textContent, /Outgoing \(2\)/);
  assert.match(reverse.children[0].textContent, /Incoming \(1\)/);
  assert.equal(forward.children[1].hidden, true);
  forward.children[0].onclick();
  assert.equal(forward.children[1].hidden, false);
  assert.equal(forward.children[1].children.length, 2);
  assert.equal(ui.messages.filter((m) => m.params?.arguments?.eventId === "cell").length, 0);
  forward.children[1].children[0].onclick();
  assert.equal(ui.messages.at(-1).params.name, "execution_events");
  assert.equal(ui.messages.at(-1).params.arguments.targetId, "shell");
});

test("execution responses update shared footer and switching restores usage status", () => {
  const ui = fixture();
  const reply = (structuredContent) => ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent } });

  ui.receive({ id: 1, result: {} });
  reply(data);
  ui.nodes.get("executionTab").onclick();
  reply({ available: true, agents: [{ id: "root", role: "Root" }] });
  reply({ available: true, generation: "g", lineage: "l", events: [], nextBefore: null });
  assert.equal(ui.nodes.get("status").textContent, "Local history");
  ui.nodes.get("executionRefresh").onclick();
  assert.equal(ui.nodes.get("status").textContent, "Refreshing…");
  reply({ available: true, generation: "g", lineage: "l", events: [], nextBefore: null, gaps: true });
  assert.equal(ui.nodes.get("status").textContent, "Partial history");
  ui.nodes.get("usageTab").onclick();
  reply(data);
  assert.notEqual(ui.nodes.get("status").textContent, "Partial history");
});

test("reverse navigation opens the exact grouped script leaf", () => {
  const ui = fixture();
  const reply = (structuredContent) => ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent } });

  ui.receive({ id: 1, result: {} });
  reply(data);
  ui.nodes.get("executionTab").onclick();
  reply({ available: true, agents: [{ id: "root", role: "Root" }] });
  const cell = { id: "cell", kind: "call", title: "Grouped tool call", group: { childCount: 0, referenceCount: 1 } };
  const shell = { id: "shell", kind: "shell", processBackReferences: [{ eventId: "cell" }] };

  reply({ available: true, generation: "g", lineage: "l", events: [cell, shell], nextBefore: null });
  const row = (id) => ui.nodes.get("executionRows").children.find((el) => el.dataset.eventId === id);
  const menu = row("shell").children[0].children[2].children[0].children[0];

  menu.children[0].onclick();
  menu.children[1].children[0].onclick();
  reply({ available: true, generation: "g", lineage: "l", events: [cell], nextBefore: null });
  assert.equal(row("cell").open, true);
  const script = row("cell").children.at(-1).children[0];

  assert.equal(script.dataset.scriptId, "cell");
  assert.equal(script.open, true);
  assert.equal(ui.scrollTargets.at(-1).dataset.scriptId, "cell");
  assert.equal(ui.messages.at(-1).params.arguments.eventId, "cell");
});

test("By turn persists mode and traverses both ancestors without synthetic script", () => {
  const ui = fixture();
  const reply = (structuredContent) => ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent } });

  ui.receive({ id: 1, result: {} });
  reply(data);
  ui.nodes.get("executionTab").onclick();
  reply({ available: true, agents: [{ id: "root", role: "Root" }] });
  reply({ available: true, generation: "g", lineage: "l", events: [], nextBefore: null });
  const mode = ui.nodes.get("executionMode");

  mode.value = "turn";
  mode.onchange();
  assert.equal(ui.storage.get("codexUsage.executionMode"), "turn");
  assert.equal(ui.messages.at(-1).params.arguments.view, "turn");
  const turn = { id: "turn-1", kind: "turn", turnId: "1234567890", status: "completed", group: { childCount: 1 } };
  const shell = { id: "shell", kind: "shell", cellReference: "cell" };
  const cell = { id: "cell", kind: "call", title: "Grouped tool call", group: { childCount: 1 } };
  const page = (events, extra = {}) => ({
    available: true,
    generation: "g",
    lineage: "l",
    events,
    nextBefore: null,
    ...extra
  });

  reply(page([turn, shell]));
  const row = (id) => ui.nodes.get("executionRows").children.find((el) => el.dataset.eventId === id);

  assert.equal(
    row("turn-1")
      .children.at(-1)
      .children.some((e) => e.dataset?.scriptId),
    false
  );
  const jump = row("shell").children[0].children[2].children.find((e) => e.textContent === "↗ Code cell");

  jump.onclick();
  assert.equal(ui.messages.at(-1).params.arguments.targetId, "cell");
  reply(page([turn], { targetParent: "turn-1" }));
  assert.equal(ui.messages.at(-1).params.arguments.parentId, "turn-1");
  reply(page([cell], { targetParent: "turn-1" }));
  assert.equal(ui.messages.at(-1).params.arguments.targetId, undefined);
  reply(page([cell]));
  assert.equal(row("turn-1").open, true);
  assert.equal(ui.messages.at(-1).params.arguments.targetId, "cell");
  reply(page([cell], { targetParent: "turn-1" }));
  assert.equal(ui.messages.filter((m) => m.params?.arguments?.eventId === "cell").length, 0);
  assert.equal(ui.scrollTargets.at(-1).dataset.eventId, "cell");
});

test("By turn refresh restores expanded cell and filters through descendants", () => {
  const ui = fixture();
  const reply = (structuredContent) => ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent } });

  ui.receive({ id: 1, result: {} });
  reply(data);
  ui.nodes.get("executionTab").onclick();
  reply({ available: true, agents: [{ id: "root", role: "Root" }] });
  reply({ available: true, generation: "initial", events: [], nextBefore: null });
  const mode = ui.nodes.get("executionMode");

  mode.value = "turn";
  mode.onchange();
  const turn = (status) => ({
    id: "t",
    kind: "turn",
    turnId: "t",
    status,
    group: { childCount: 1, childKinds: ["call", "shell"] }
  });
  const cell = { id: "c", kind: "call", title: "Grouped tool call", group: { childCount: 1, childKinds: ["shell"] } };
  const page = (g, events) => ({
    available: true,
    generation: g,
    lineage: g,
    sourceLineage: "s",
    events,
    nextBefore: null,
    total: events.length
  });
  const root = () => ui.nodes.get("executionRows").children.find((e) => e.dataset.eventId === "t");
  const nested = () =>
    root()
      .children.at(-1)
      .children.find((e) => e.dataset.eventId === "c");

  reply(page("g1", [turn("running")]));
  root().open = true;
  root().ontoggle();
  reply(page("g1", [cell]));
  nested().open = true;
  nested().ontoggle();
  reply(page("g1", [{ id: "old", kind: "shell" }]));
  ui.nodes.get("executionRefresh").onclick();
  reply(page("g2", [turn("completed")]));
  assert.equal(ui.messages.at(-1).params.arguments.parentId, "t");
  reply(page("g2", [cell]));
  assert.equal(ui.messages.at(-1).params.arguments.parentId, "c");
  reply(page("g2", [{ id: "new", kind: "shell" }]));
  assert.equal(root().open, true);
  assert.equal(nested().open, true);
  assert.equal(root().children[0].children[3].textContent, "Completed");
  const filter = ui.nodes.get("executionFilter");

  filter.value = "shell";
  filter.onchange();
  assert.ok(root());
  assert.ok(nested());
  assert.deepEqual(
    Array.from(
      nested()
        .children.at(-1)
        .children.filter((e) => e.dataset.eventId),
      (e) => e.dataset.eventId
    ),
    ["new"]
  );
});

test("root pagination ignores duplicate clicks and overlapping event IDs", () => {
  const ui = fixture();
  const reply = (structuredContent) => ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent } });

  ui.receive({ id: 1, result: {} });
  reply(data);
  ui.nodes.get("executionTab").onclick();
  reply({ available: true, agents: [{ id: "root", role: "Root" }] });
  const page = (ids, nextBefore) => ({
    available: true,
    generation: "g",
    lineage: "l",
    events: ids.map((id) => ({ id, kind: "shell" })),
    nextBefore
  });

  reply(page(["3", "4"], 2));
  const older = ui.nodes.get("executionOlderBottom");
  const existing = ui.nodes.get("executionRows").children.find((e) => e.dataset.eventId === "4");

  older.onclick();
  const count = ui.messages.length;

  older.onclick();
  assert.equal(ui.messages.length, count);
  reply(page(["2", "3"], 1));
  const ids = () =>
    Array.from(
      ui.nodes.get("executionRows").children.filter((e) => e.dataset.eventId),
      (e) => e.dataset.eventId
    );

  assert.deepEqual(ids(), ["4", "3", "2"]);
  assert.equal(
    ui.nodes.get("executionRows").children.find((e) => e.dataset.eventId === "4"),
    existing
  );
  const order = ui.nodes.get("executionOrder");

  order.value = "oldest";
  order.onchange();
  assert.deepEqual(ids(), ["2", "3", "4"]);
  assert.equal(
    ui.nodes.get("executionRows").children.find((e) => e.dataset.eventId === "4"),
    existing
  );
  assert.equal(older.hidden, true);
  assert.equal(ui.nodes.get("executionOlder").hidden, false);
  const existingOldest = ui.nodes.get("executionRows").children.find((e) => e.dataset.eventId === "2");

  ui.nodes.get("executionOlder").onclick();
  reply(page(["1"], null));
  assert.equal(
    ui.nodes.get("executionRows").children.find((e) => e.dataset.eventId === "2"),
    existingOldest
  );
  assert.deepEqual(ids(), ["1", "2", "3", "4"]);
  assert.equal(ui.nodes.get("executionOlder").hidden, true);
});

test("container ordering is independent and does not request history", () => {
  const ui = fixture();
  const reply = (structuredContent) => ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent } });

  ui.receive({ id: 1, result: {} });
  reply(data);
  ui.nodes.get("executionTab").onclick();
  reply({ available: true, agents: [{ id: "root", role: "Root" }] });
  const cell = (id) => ({ id, kind: "call", group: { childCount: 2 } });

  reply({ available: true, generation: "g", events: [cell("a"), cell("b")], nextBefore: null });
  const sort = (id) =>
    ui.nodes
      .get("executionRows")
      .children.find((e) => e.dataset.eventId === id)
      .children[1].children.find((node) => node.className === "execution-child-order");

  assert.match(sort("a").textContent, /Oldest/);
  assert.match(sort("b").textContent, /Oldest/);
  const row = ui.nodes.get("executionRows").children.find((e) => e.dataset.eventId === "a");
  const toolbar = row.children[1];
  const more = toolbar.children[0].children[0];

  assert.equal(more.textContent, "Load older events");
  const count = ui.messages.length;

  sort("a").onclick();
  assert.equal(row.children.at(-1).children.at(-1), more);
  sort("a").onclick();
  assert.equal(toolbar.children[0].children[0], more);
  sort("a").onclick();
  assert.match(sort("a").textContent, /Newest/);
  assert.match(sort("b").textContent, /Oldest/);
  assert.equal(ui.messages.length, count);
});

test("By turn locates unloaded cell through contiguous root and child pages", () => {
  const ui = fixture();
  const reply = (structuredContent) => ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent } });

  ui.receive({ id: 1, result: {} });
  reply(data);
  ui.nodes.get("executionTab").onclick();
  reply({ available: true, agents: [{ id: "root", role: "Root" }] });
  const page = (events, nextBefore = null, extra = {}) => ({
    available: true,
    generation: "g",
    lineage: "l",
    events,
    nextBefore,
    ...extra
  });

  reply(page([]));
  const mode = ui.nodes.get("executionMode");

  mode.value = "turn";
  mode.onchange();
  const turn = (id) => ({ id, kind: "turn", turnId: id, group: { childCount: 3 } });
  const cell = { id: "cell", kind: "call", group: { childCount: 1 } };
  const shell = { id: "shell", kind: "shell", cellReference: "cell" };

  reply(page([turn("recent"), shell], 4));
  const root = (id) => ui.nodes.get("executionRows").children.find((e) => e.dataset.eventId === id);

  root("shell").children[0].children[2].children[0].onclick();
  reply(page([turn("old")], null, { targetParent: "old" }));
  assert.equal(ui.messages.at(-1).params.arguments.before, 4);
  reply(page([turn("middle")], 2));
  reply(page([turn("old")], null, { targetParent: "old" }));
  assert.equal(ui.messages.at(-1).params.arguments.before, 2);
  reply(page([turn("old")]));
  reply(page([turn("old")], null, { targetParent: "old" }));
  assert.equal(ui.messages.at(-1).params.arguments.parentId, "old");
  reply(page([cell], null, { targetParent: "old" }));
  assert.equal(ui.messages.at(-1).params.arguments.parentId, "old");
  assert.equal(ui.messages.at(-1).params.arguments.targetId, undefined);
  reply(page([{ id: "child-new", kind: "shell" }], 1));
  reply(page([cell], null, { targetParent: "old" }));
  assert.equal(ui.messages.at(-1).params.arguments.before, 1);
  reply(page([cell]));
  reply(page([cell], null, { targetParent: "old" }));
  assert.ok(root("recent"));
  assert.ok(root("middle"));
  assert.ok(root("shell"));
  assert.ok(root("old").open);
  const children = root("old").children.at(-1).children;

  assert.deepEqual(
    Array.from(
      children.filter((e) => e.dataset.eventId),
      (e) => e.dataset.eventId
    ),
    ["cell", "child-new"]
  );
  assert.equal(ui.scrollTargets.at(-1).dataset.eventId, "cell");
  assert.equal(ui.scrollTargets.at(-1).highlighted, true);
  assert.equal(ui.messages.filter((m) => m.params?.arguments?.eventId === "cell").length, 0);
});

test("stale reference locator refreshes history and retries once", () => {
  const ui = fixture();
  const reply = (structuredContent) => ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent } });

  ui.receive({ id: 1, result: {} });
  reply(data);
  ui.nodes.get("executionTab").onclick();
  reply({ available: true, agents: [{ id: "root", role: "Root" }] });
  const cell = { id: "cell", kind: "call", group: { childCount: 0 } };
  const shell = { id: "shell", kind: "shell", cellReference: "cell" };
  const page = (g) => ({
    available: true,
    generation: g,
    lineage: g,
    sourceLineage: "s",
    events: [cell, shell],
    nextBefore: null
  });

  reply(page("g1"));
  const jump = () =>
    ui.nodes
      .get("executionRows")
      .children.find((e) => e.dataset.eventId === "shell")
      .children[0].children[2].children[0].onclick();

  jump();
  reply({ available: false, stale: true });
  assert.equal(ui.messages.at(-1).params.arguments.targetId, undefined);
  reply(page("g2"));
  assert.equal(ui.messages.at(-1).params.arguments.targetId, "cell");
  assert.equal(ui.messages.at(-1).params.arguments.generation, "g2");
  reply(page("g2"));
  assert.equal(ui.scrollTargets.at(-1).dataset.eventId, "cell");
  jump();
  reply({ available: false, stale: true });
  reply(page("g3"));
  reply({ available: false, stale: true });
  reply(page("g4"));
  assert.equal(ui.scrollTargets.length, 1);
});

test("nonadvancing root cursor preserves loaded history", () => {
  const ui = fixture();
  const reply = (structuredContent) => ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent } });

  ui.receive({ id: 1, result: {} });
  reply(data);
  ui.nodes.get("executionTab").onclick();
  reply({ available: true, agents: [{ id: "root", role: "Root" }] });
  const page = (id, nextBefore) => ({ available: true, generation: "g", events: [{ id, kind: "shell" }], nextBefore });

  reply(page("recent", 2));
  ui.nodes.get("executionOlderBottom").onclick();
  reply(page("unexpected", 2));
  assert.deepEqual(
    Array.from(ui.nodes.get("executionRows").children, (e) => e.dataset.eventId),
    ["recent"]
  );
  assert.match(ui.nodes.get("status").textContent, /cursor did not advance/);
  ui.nodes.get("executionOlderBottom").onclick();
  reply(page("older", null));
  assert.deepEqual(
    Array.from(ui.nodes.get("executionRows").children, (e) => e.dataset.eventId),
    ["recent", "older"]
  );
});

test("loading child history preserves unrelated root DOM nodes", () => {
  const ui = fixture();
  const reply = (structuredContent) => ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent } });

  ui.receive({ id: 1, result: {} });
  reply(data);
  ui.nodes.get("executionTab").onclick();
  reply({ available: true, agents: [{ id: "root", role: "Root" }] });
  const page = (events) => ({ available: true, generation: "g", lineage: "l", events, nextBefore: null });

  reply(
    page([
      { id: "a", kind: "call", group: { childCount: 1 } },
      { id: "b", kind: "shell" }
    ])
  );
  const root = (id) => ui.nodes.get("executionRows").children.find((e) => e.dataset.eventId === id);
  const a = root("a"),
    b = root("b"),
    summary = a.children[0];

  a.open = true;
  a.ontoggle();
  reply(page([{ id: "child", kind: "shell" }]));
  assert.equal(root("a"), a);
  assert.equal(root("b"), b);
  assert.equal(a.children[0], summary);
  const child = a.children.at(-1).children.find((e) => e.dataset.eventId === "child");
  const sort = a.children[1].children.find((node) => node.className === "execution-child-order");

  sort.onclick();
  assert.equal(
    a.children.at(-1).children.find((e) => e.dataset.eventId === "child"),
    child
  );
  assert.equal(root("a"), a);
  assert.equal(root("b"), b);
  assert.equal(a.children[0], summary);
});

test("same-generation refresh preserves unchanged cards and updates changed metadata", () => {
  const ui = fixture();
  const reply = (structuredContent) => ui.receive({ id: ui.messages.at(-1).id, result: { structuredContent } });

  ui.receive({ id: 1, result: {} });
  reply(data);
  ui.nodes.get("executionTab").onclick();
  reply({ available: true, agents: [{ id: "root", role: "Root" }] });
  const page = (events) => ({ available: true, generation: "g", lineage: "l", events, nextBefore: null });
  const a = { id: "a", kind: "shell", outputChars: 3 },
    b = { id: "b", kind: "shell", exitCode: 0 };

  reply(page([a, b]));
  const root = (id) => ui.nodes.get("executionRows").children.find((e) => e.dataset.eventId === id);
  const first = root("a"),
    second = root("b");

  ui.nodes.get("executionRefresh").onclick();
  reply(page([a, b]));
  assert.equal(root("a"), first);
  assert.equal(root("b"), second);
  ui.nodes.get("executionRefresh").onclick();
  reply(page([a, { ...b, exitCode: 1 }, { id: "c", kind: "shell" }]));
  assert.equal(root("a"), first);
  assert.notEqual(root("b"), second);
  assert.ok(root("c"));
  assert.match(
    root("b")
      .children[0].children[1].children.map((node) => node.textContent)
      .join(" "),
    /Exit code: 1/
  );
  assert.deepEqual(
    Array.from(ui.nodes.get("executionRows").children, (node) => node.dataset.eventId),
    ["c", "b", "a"]
  );
});
