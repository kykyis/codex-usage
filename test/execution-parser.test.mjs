import test from "node:test";
import assert from "node:assert/strict";
import {
  parseExecutionRecord,
  linkExecutionCalls,
  characterCount,
  outputText
} from "../src/collector/execution-parser.mjs";

const parse = (type, payload, ordinal = 1, thread = "root") =>
  parseExecutionRecord({ type, payload, timestamp: "2026-12-15T05:58:50Z" }, ordinal, thread);

test("flat calls and results link only by exact thread and call ID", () => {
  const call = parse("response_item", {
    type: "custom_tool_call",
    name: "exec",
    call_id: "c",
    input: "await Promise.all([])"
  });
  const shell = parse(
    "event_msg",
    {
      type: "item_completed",
      started_at_ms: 10,
      completed_at_ms: 20,
      item: { type: "CommandExecution", command: "echo ok", aggregated_output: "ok", exit_code: 0 }
    },
    2
  );
  const out = parse(
    "response_item",
    { type: "custom_tool_call_output", call_id: "c", output: [{ type: "input_text", text: "ok" }] },
    3
  );
  const late = { ...shell, id: "4" };
  const events = linkExecutionCalls([call, shell, out, late]);

  assert.deepEqual(
    events.map((x) => x.id),
    ["1", "2", "3", "4"]
  );
  assert.equal(events[2].title, "Group output");
  assert.equal(events[2].relatedEventId, "1");
  assert.equal(events[1].durationMs, 10);
  assert.equal(events[1].relatedEventId, undefined);
  assert.equal(linkExecutionCalls([call, { ...out, threadId: "child" }])[1].relatedEventId, undefined);
  assert.equal(linkExecutionCalls([call, { ...call, id: "5" }, out])[2].relatedEventId, undefined);
});

test("counts saved text in Unicode code points, excluding images", () => {
  assert.equal(characterCount("a😀"), 2);
  assert.equal(characterCount(""), 0);
  assert.equal(characterCount(null), null);
  assert.equal(
    outputText([
      { type: "text", text: "a" },
      { type: "image", data: "base64" },
      { type: "input_text", text: "😀" }
    ]),
    "a😀"
  );
  assert.equal(outputText([{ type: "image", data: "base64" }]), null);
});

test("MCP result and model output are independent", () => {
  const raw = parse("event_msg", {
    type: "item_completed",
    item: {
      type: "McpToolCall",
      server: "context7",
      tool: "query-docs",
      result: { content: [{ type: "text", text: "abcdef" }] }
    }
  });
  const out = parse("response_item", {
    type: "custom_tool_call_output",
    call_id: "c",
    output: [{ type: "input_text", text: "abc" }]
  });

  assert.equal(raw.outputChars, 6);
  assert.equal(out.outputChars, 3);
  assert.equal(raw.callId, null);
});

test("private records and encrypted message bodies are not exposed", () => {
  for (const role of ["developer", "system"]) {
    assert.equal(
      parse("response_item", { type: "message", role, content: [{ type: "input_text", text: "secret" }] }),
      null
    );
  }

  assert.equal(parse("response_item", { type: "reasoning", encrypted_content: "secret" }), null);
  assert.equal(parse("world_state", { secret: "secret" }), null);
  const agent = parse("response_item", {
    type: "function_call",
    name: "spawn_agent",
    arguments: JSON.stringify({ task_name: "child", message: "secret" })
  });

  assert.equal(agent.arguments.message, "[unavailable]");
  assert.equal(
    parse("agent_message", {
      author: "root",
      recipient: "child",
      content: [{ type: "encrypted_content", text: "secret" }]
    }).output,
    null
  );
});

test("custom JS and nested argument strings remain unchanged", () => {
  const call = parse("response_item", { type: "custom_tool_call", name: "exec", input: "123" });

  assert.equal(call.arguments, "123");
  const fn = parse("response_item", { type: "function_call", name: "test", arguments: '{"value":"123"}' });

  assert.equal(fn.arguments.value, "123");
});

test("unknown and malformed records do not become events", () => {
  for (const record of [
    null,
    {},
    { type: "event_msg", payload: { type: "item_completed" } },
    { type: "unknown", payload: {} }
  ]) {
    assert.equal(parseExecutionRecord(record, 1, "root"), null);
  }
});

test("duplicate outputs are not linked", () => {
  const call = parse("response_item", { type: "custom_tool_call", name: "exec", call_id: "c" });
  const out = parse("response_item", { type: "custom_tool_call_output", call_id: "c", output: "ok" }, 2);

  assert.equal(linkExecutionCalls([call, out, { ...out, id: "3" }])[1].relatedEventId, undefined);
});

test("structured-only MCP results are labeled as serialized JSON", () => {
  const event = parse("event_msg", {
    type: "item_completed",
    item: { type: "McpToolCall", result: { structuredContent: { count: 2 } } }
  });

  assert.equal(event.output, '{"count":2}');
  assert.equal(event.outputFormat, "json");
  assert.equal(event.outputChars, 11);
  const image = parse("event_msg", {
    type: "item_completed",
    item: { type: "McpToolCall", result: { content: [{ type: "image", data: "base64" }] } }
  });

  assert.equal(image.output, null);
});

test("structured MCP output excludes explicit ciphertext fields", () => {
  const event = parse("event_msg", {
    type: "item_completed",
    item: {
      type: "McpToolCall",
      result: { structuredContent: { nested: { ciphertext: "secret", encrypted_content: "hidden" }, count: 2 } }
    }
  });

  assert.deepEqual(JSON.parse(event.output), {
    nested: { ciphertext: "[encrypted]", encrypted_content: "[encrypted]" },
    count: 2
  });
});

test("file change keeps exact stdout and stderr boundaries", () => {
  const event = parseExecutionRecord(
    {
      type: "event_msg",
      payload: { type: "item_completed", item: { type: "FileChange", stdout: "😀", stderr: "error" } }
    },
    1,
    "root"
  );

  assert.equal(event.stdoutLength, 2);
  assert.equal(event.stderrLength, 5);
  assert.equal(event.output, "😀error");
  assert.equal(event.outputChars, 6);
});

test("grouping metadata preserves exact identifiers and first header only", () => {
  const wait = parse("response_item", {
    type: "custom_tool_call",
    name: "functions.wait",
    call_id: "w",
    input: '{"cell_id":"g4:42"}'
  });

  assert.equal(wait.toolName, "functions.wait");
  assert.equal(wait.waitCellId, "g4:42");
  const out = parse("response_item", {
    type: "custom_tool_call_output",
    call_id: "w",
    output: [{ type: "input_text", text: "Script running with cell ID g4:42\nOutput:" }]
  });

  assert.deepEqual(out.cellHeader, { state: "running", cellId: "g4:42" });
  const fake = parse("response_item", {
    type: "custom_tool_call_output",
    call_id: "w",
    output: "ordinary output\nScript running with cell ID g4:4"
  });

  assert.equal(fake.cellHeader, null);
  const shell = parse("event_msg", { type: "item_completed", item: { type: "CommandExecution", id: "exec-123" } });

  assert.equal(shell.itemId, "exec-123");
  assert.equal(shell.callId, null);
});

test("turn ownership uses only the canonical envelope and never propagates through call links", () => {
  const call = parse("response_item", {
    type: "custom_tool_call",
    name: "exec",
    call_id: "c",
    turn_id: "wrong",
    internal_chat_message_metadata_passthrough: { turn_id: "turn-a" }
  });
  const out = parse(
    "response_item",
    {
      type: "custom_tool_call_output",
      call_id: "c",
      internal_chat_message_metadata_passthrough: { turn_id: "turn-b" }
    },
    2
  );
  const shell = parse(
    "event_msg",
    { type: "item_completed", turn_id: "turn-c", item: { type: "CommandExecution", turn_id: "wrong" } },
    3
  );

  assert.equal(call.turnId, "turn-a");
  assert.equal(shell.turnId, "turn-c");
  const linked = linkExecutionCalls([call, out, shell]);

  assert.equal(linked[1].turnId, "turn-b");
  assert.equal(linked[1].relatedEventId, "1");

  for (const value of [undefined, null, 42, {}, [], "", " ", " padded "]) {
    assert.equal(
      parse("response_item", {
        type: "custom_tool_call",
        turn_id: "wrong",
        internal_chat_message_metadata_passthrough: { turn_id: value }
      }).turnId,
      undefined
    );
    assert.equal(
      parse("event_msg", {
        type: "item_completed",
        turn_id: value,
        item: { type: "CommandExecution", turn_id: "wrong" }
      }).turnId,
      undefined
    );
  }
});

test("shell process identity is lossless and zero exit code is retained", () => {
  for (const [input, expected] of [
    [123, "123"],
    ["90071992547409931234", "90071992547409931234"],
    [9007199254740992, null],
    ["12x", null],
    [-1, null],
    [null, null]
  ]) {
    const event = parse("event_msg", {
      type: "item_completed",
      item: { type: "CommandExecution", process_id: input, exit_code: 0 }
    });

    assert.equal(event.processId, expected);
    assert.equal(event.exitCode, 0);
  }
});
test("followup messages are redacted before details or copy", () => {
  for (const type of ["function_call", "custom_tool_call"]) {
    for (const name of ["followup_task", "agents.followup_task"]) {
      const event = parse("response_item", {
        type,
        name,
        arguments: JSON.stringify({ target: "luna", message: "opaque-secret" })
      });

      assert.deepEqual(event.arguments, { target: "luna", message: "[unavailable]" });
      assert.equal(parse("response_item", { type, name, arguments: "opaque-secret" }).arguments, null);
      assert.equal(parse("response_item", { type, name, arguments: ["opaque-secret"] }).arguments, null);
    }
  }
});

test("web extension and collaboration events expose allowlisted fields", () => {
  const web = parse("event_msg", {
    type: "item_completed",
    item: {
      type: "Extension",
      kind: "web.search",
      action: { type: "findInPage", url: "https://example.com", pattern: "test" },
      results: [{ title: "result" }]
    }
  });

  assert.equal(web.kind, "web");
  assert.equal(web.title, "Find in web page");
  assert.equal(web.arguments.pattern, "test");
  assert.equal(web.outputFormat, "json");
  const agent = parse("event_msg", {
    type: "item_completed",
    item: {
      type: "CollabAgentToolCall",
      tool: "wait",
      receiver_thread_ids: ["child"],
      prompt: "private",
      agents_states: { child: "completed" }
    }
  });

  assert.equal(agent.kind, "agent_operation");
  assert.equal(agent.title, "Wait for agents");
  assert.deepEqual(agent.arguments.receiverThreadIds, ["child"]);
  assert.equal(JSON.stringify(agent).includes("private"), false);
});

test("unknown web action remains neutral and missing results stay absent", () => {
  const e = parse("event_msg", {
    type: "item_completed",
    item: { type: "Extension", kind: "web.search", action: { type: "future", url: "https://example.com" } }
  });

  assert.equal(e.title, "Web operation");
  assert.equal(e.output, null);
  assert.equal(e.status, null);
});

test("web action accepts recorded camel case and protocol snake case", () => {
  for (const [type, title] of [
    ["openPage", "Open web page"],
    ["open_page", "Open web page"],
    ["findInPage", "Find in web page"],
    ["find_in_page", "Find in web page"]
  ]) {
    const e = parse("event_msg", {
      type: "item_completed",
      item: { type: "Extension", kind: "web.search", action: { type, url: "https://example.com" } }
    });

    assert.equal(e.title, title);
  }
});
test("agent activity and collaboration wait are not deduplicated by receiver or time", () => {
  const events = [
    parse(
      "event_msg",
      { type: "item_completed", item: { type: "SubAgentActivity", id: "a", agent_thread_id: "child" } },
      1
    ),
    parse(
      "event_msg",
      {
        type: "item_completed",
        item: { type: "CollabAgentToolCall", id: "b", tool: "wait", receiver_thread_ids: ["child"] }
      },
      2
    )
  ];

  assert.equal(linkExecutionCalls(events).length, 2);
});
