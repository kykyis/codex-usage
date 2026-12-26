import test from "node:test";
import assert from "node:assert/strict";
import { classifyTool, isAgentOperation } from "../src/shared/tool-catalog.mjs";
import { parseExecutionRecord } from "../src/collector/execution-parser.mjs";
const call = (toolName, toolNamespace = null) => ({ kind: "call", toolName, toolNamespace });

test("observed agent namespaces and legacy names", () => {
  for (const name of ["spawn_agent", "wait_agent", "list_agents", "interrupt_agent", "send_message", "followup_task"]) {
    assert.equal(isAgentOperation(call(name, "collaboration")), true);
    assert.equal(isAgentOperation(call("collaboration." + name)), true);
    assert.equal(isAgentOperation(call(name, "mcp__custom")), false);
    assert.equal(isAgentOperation(call(name, "custom")), false);
  }

  assert.equal(isAgentOperation(call("list_agent_models")), true);
  assert.equal(classifyTool(call("wait")).category, "script");
  assert.equal(classifyTool(call("sleep", "clock")).label, "Sleep");
});
test("external provider and unknown fallback preserve names", () => {
  assert.equal(
    classifyTool({ kind: "mcp", toolServer: "codex_apps", toolName: "github.fetch_file" }).provider,
    "GitHub"
  );
  assert.equal(classifyTool({ kind: "mcp", toolServer: "codex_app", toolName: "read_thread" }).provider, "Codex App");
  assert.equal(classifyTool(call("js", "mcp__cua_repl")).provider, "Computer Use");
  assert.equal(classifyTool(call("some_method")).category, "unknown");
  assert.equal(classifyTool(call("some_method")).label, "some_method");
});
test("parser preserves namespace and existing redaction", () => {
  const event = parseExecutionRecord(
    {
      type: "response_item",
      payload: {
        type: "function_call",
        name: "send_message",
        namespace: "collaboration",
        arguments: '{"message":"secret","target":"agent"}'
      }
    },
    1,
    "thread"
  );

  assert.equal(event.toolNamespace, "collaboration");
  assert.equal(event.toolSource, "function_call");
  assert.equal(event.arguments.message, "[unavailable]");
  assert.equal(event.arguments.target, "agent");
});
test("parser preserves MCP server and method separately", () => {
  const event = parseExecutionRecord(
    {
      type: "event_msg",
      payload: {
        type: "item_completed",
        item: { type: "McpToolCall", server: "codex_apps", tool: "github.fetch_file" }
      }
    },
    1,
    "thread"
  );

  assert.equal(event.toolServer, "codex_apps");
  assert.equal(event.toolName, "github.fetch_file");
  assert.equal(event.title, "codex_apps / github.fetch_file");
});

test("external exec and wait never establish Code Mode identity", async () => {
  const { codeModeOperation } = await import("../src/shared/tool-catalog.mjs");
  const { groupExecution } = await import("../src/collector/execution-grouping.mjs");

  for (const name of ["exec", "wait"]) {
    assert.equal(codeModeOperation(call(name)), name);
    assert.equal(codeModeOperation(call(name, "mcp__custom")), null);
    assert.equal(codeModeOperation(call("custom." + name)), null);
  }

  const parse = (name, namespace, id, args) =>
    parseExecutionRecord(
      {
        type: "response_item",
        payload: { type: "function_call", name, namespace, call_id: String(id), arguments: JSON.stringify(args) }
      },
      id,
      "thread"
    );
  const externalExec = parse("exec", "mcp__custom", 1, {});
  const externalWait = parse("wait", "mcp__custom", 2, { cell_id: "cell" });

  assert.notEqual(externalExec.title, "Grouped tool call");
  assert.equal(externalWait.waitCellId, undefined);
  assert.equal(groupExecution([externalExec, externalWait]).groups.length, 0);
});

test("UI titles preserve provider and unknown technical identity", async () => {
  const { eventTitle } = await import("../src/ui/execution-format.mjs");

  assert.equal(eventTitle(call("send_message", "collaboration")), "Send agent message");
  assert.equal(eventTitle(call("send_message", "mcp__custom")), "custom / send_message");
  assert.equal(eventTitle(call("send_message", "custom")), "custom.send_message");
  assert.equal(
    eventTitle({ kind: "mcp", toolServer: "codex_apps", toolName: "github.fetch_file" }),
    "GitHub / fetch_file"
  );
  assert.equal(
    eventTitle({ kind: "mcp", toolServer: "codex_apps", toolName: "future.method" }),
    "codex_apps / future.method"
  );
  assert.equal(eventTitle({ kind: "call_output", title: "Group output" }), "Script response");
});
test("explicit legacy Code Mode identifiers retain classification", async () => {
  const { codeModeOperation } = await import("../src/shared/tool-catalog.mjs");

  for (const name of ["exec", "wait"]) {
    assert.equal(codeModeOperation(call("functions." + name)), name);
    assert.equal(classifyTool(call("functions." + name)).category, "script");
    assert.equal(codeModeOperation(call("functions." + name, "mcp__custom")), null);
  }
});

test("SVG icons distinguish providers and preserve unknown fallback", async () => {
  const { eventIcon } = await import("../src/ui/execution-format.mjs");
  const previous = globalThis.document;
  const element = () => ({
    style: {},
    attributes: {},
    children: [],
    setAttribute(k, v) {
      this.attributes[k] = v;
    },
    append(child) {
      this.children.push(child);
    }
  });

  globalThis.document = { createElement: element, createElementNS: element };

  try {
    const path = (event) => eventIcon(event).children[0].children[0].attributes.d;
    const providers = [
      "github",
      "writing_style",
      "plugin_management",
      "codex_app",
      "context7",
      "jetbrains",
      "cua_repl",
      "usage"
    ];
    const icons = providers.map((toolServer) => path({ kind: "mcp", toolServer, toolName: "method" }));

    assert.equal(new Set(icons).size, providers.length);
    const plug = path({ kind: "mcp", toolServer: "future", toolName: "method" });

    assert.ok(!icons.includes(plug));
    const unknown = path(call("future_method"));

    assert.equal(path(call("send_message", "custom")), unknown);
    assert.equal(path(call("send_message", "mcp__future")), plug);
    assert.notEqual(path(call("send_message", "collaboration")), unknown);
    assert.equal(path({ kind: "mcp", toolServer: "codex_apps", toolName: "github.fetch_file" }), icons[0]);
    assert.notEqual(path(call("spawn_agent", "collaboration")), path(call("wait_agent", "collaboration")));
  } finally {
    if (previous === undefined) {
      delete globalThis.document;
    } else {
      globalThis.document = previous;
    }
  }
});
