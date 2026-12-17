import { codeModeOperation } from "../shared/tool-catalog.mjs";
// Normalize observable rollout events; grouping is a separate projection.
const str = (value) => (typeof value === "string" ? value : null);
const turnId = (value) => (typeof value === "string" && value.trim() === value && value.length > 0 ? value : null);
const number = (value) => (Number.isFinite(value) ? value : null);

export function processId(value) {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 0 ? String(value) : null;
  }

  return typeof value === "string" && /^(0|[1-9][0-9]*)$/.test(value) && value.length <= 32 ? value : null;
}
const object = (value) => value !== null && typeof value === "object";

export function outputText(value) {
  if (typeof value === "string") {
    return value;
  }

  if (Array.isArray(value)) {
    const texts = value
      .filter((block) => ["text", "input_text", "output_text"].includes(block?.type) && typeof block.text === "string")
      .map((block) => block.text);

    return texts.length ? texts.join("") : null;
  }

  if (object(value) && Array.isArray(value.content)) {
    return outputText(value.content);
  }

  return null;
}

export function characterCount(text) {
  if (typeof text !== "string") {
    return null;
  }

  let count = 0;

  for (const character of text) {
    count++;
  }

  return count;
}

function safeArguments(value) {
  if (typeof value === "string") {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map(safeArguments);
  }

  if (!object(value)) {
    return value ?? null;
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      ["encrypted_content", "ciphertext"].includes(key) ? "[encrypted]" : safeArguments(item)
    ])
  );
}

// Inspect only the first saved text block and its first line.
export function cellHeader(value) {
  if (typeof value === "string") {
    try {
      const decoded = JSON.parse(value);

      if (Array.isArray(decoded) || typeof decoded === "string") {
        value = decoded;
      }
    } catch {
      /* plain text */
    }
  }

  const first = Array.isArray(value) ? value[0]?.text : value;

  if (typeof first !== "string") {
    return null;
  }

  const line = first.split(/\r?\n/, 1)[0].trim();
  const running = /^Script running with cell ID (\S+)$/.exec(line);

  if (running) {
    return { state: "running", cellId: running[1] };
  }

  const terminal = /^Script (completed|failed|terminated|cancelled|timed out)$/i.exec(line);

  return terminal ? { state: terminal[1].toLowerCase(), cellId: null } : null;
}

export function parseExecutionRecord(record, ordinal, threadId) {
  const p = record?.payload;

  if (!object(p)) {
    return null;
  }

  const base = {
    id: String(ordinal),
    threadId,
    timestamp: str(record.timestamp),
    callId: null,
    startedAt: null,
    completedAt: null,
    durationMs: null,
    status: null,
    arguments: null,
    output: null
  };
  let event;

  if (record.type === "response_item") {
    event = parseResponseItem(p);
  } else if (record.type === "event_msg" && p.type === "item_completed") {
    event = parseCompletedItem(p);
  } else if (record.type === "agent_message" || (record.type === "event_msg" && p.type === "agent_message")) {
    event = {
      kind: "agent_message",
      title: "Agent message",
      arguments: { author: str(p.author), recipient: str(p.recipient) },
      status: "unavailable"
    };
  }

  if (!event) {
    return null;
  }

  const explicitTurn =
    record.type === "response_item"
      ? turnId(p.internal_chat_message_metadata_passthrough?.turn_id)
      : record.type === "event_msg" && p.type === "item_completed"
        ? turnId(p.turn_id)
        : null;
  const normalized = { ...base, ...event, ...(explicitTurn !== null ? { turnId: explicitTurn } : {}) };

  return { ...normalized, outputChars: characterCount(normalized.output) };
}

function parseResponseItem(p) {
  let event;

  if (p.type === "message" && ["user", "assistant"].includes(p.role)) {
    event = { kind: "message", title: p.role, output: outputText(p.content) };
  } else if (["custom_tool_call", "function_call"].includes(p.type)) {
    event = parseToolCall(p);
  } else if (["custom_tool_call_output", "function_call_output"].includes(p.type)) {
    event = {
      kind: "call_output",
      title: "Tool call output",
      callId: str(p.call_id),
      output: outputText(p.output),
      cellHeader: cellHeader(p.output)
    };
  }

  return event;
}

function parseCompletedItem(p) {
  let event;
  const item = p.item;

  if (!object(item)) {
    return null;
  }

  const start = number(p.started_at_ms);
  const end = number(p.completed_at_ms);
  const timing = {
    startedAt: start,
    completedAt: end,
    durationMs: start !== null && end !== null && end >= start ? end - start : null,
    status: str(item.status),
    itemId: str(item.id)
  };

  if (item.type === "McpToolCall") {
    event = parseMcpItem(item, timing);
  } else if (item.type === "CommandExecution") {
    event = {
      ...timing,
      kind: "shell",
      title: "Shell command",
      arguments: { command: item.command ?? null, cwd: str(item.cwd) },
      processId: processId(item.process_id),
      exitCode: number(item.exit_code),
      output: str(item.aggregated_output)
    };
  } else if (item.type === "FileChange") {
    event = {
      ...timing,
      kind: "file_change",
      title: "File change",
      arguments: safeArguments(item.changes),
      stdoutLength: typeof item.stdout === "string" ? item.stdout.length : null,
      stderrLength: typeof item.stderr === "string" ? item.stderr.length : null,
      output: outputText(
        [item.stdout, item.stderr].filter((x) => typeof x === "string").map((text) => ({ type: "text", text }))
      )
    };
  } else if (item.type === "Extension" && item.kind === "web.search") {
    event = parseWebItem(item, timing);
  } else if (item.type === "CollabAgentToolCall") {
    event = parseCollaborationItem(item, timing);
  } else if (item.type === "SubAgentActivity") {
    event = {
      ...timing,
      kind: "agent",
      title: str(item.kind) ?? "Agent activity",
      arguments: {
        agentPath: str(item.agent_path),
        agentThreadId: str(item.agent_thread_id),
        model: str(item.model),
        reasoningEffort: str(item.reasoning_effort)
      }
    };
  }

  return event;
}

function parseToolCall(p) {
  let event;
  const agentMessage = /(?:^|[_.])(?:spawn_agent|send_message|followup_task)$/.test(str(p.name) ?? "");
  let raw = p.input ?? p.arguments;

  if ((p.type === "function_call" || agentMessage) && typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      /* retain original text */
    }
  }

  const args = safeArguments(raw);

  if (agentMessage && object(args) && !Array.isArray(args) && "message" in args) {
    args.message = "[unavailable]";
  }

  event = {
    kind: "call",
    title:
      codeModeOperation({ kind: "call", toolName: p.name, toolNamespace: p.namespace }) === "exec"
        ? "Grouped tool call"
        : (str(p.name) ?? "Tool call"),
    toolName: str(p.name),
    toolNamespace: str(p.namespace),
    toolSource: p.type,
    callId: str(p.call_id),
    arguments: agentMessage && (!object(args) || Array.isArray(args)) ? null : args,
    status: str(p.status)
  };

  if (codeModeOperation(event) === "wait") {
    let waitArgs = raw;

    if (typeof waitArgs === "string") {
      try {
        waitArgs = JSON.parse(waitArgs);
      } catch {
        waitArgs = null;
      }
    }

    event.waitCellId = str(waitArgs?.cell_id);
  }

  return event;
}

function parseWebItem(item, timing) {
  let event;
  const action = item.action;
  const name = str(action?.type) ?? str(action?.kind);
  const titles = {
    search: "Web search",
    openPage: "Open web page",
    open_page: "Open web page",
    findInPage: "Find in web page",
    find_in_page: "Find in web page"
  };
  const args = {};

  for (const key of ["query", "url", "pattern"]) {
    if (typeof action?.[key] === "string") {
      args[key] = action[key];
    }
  }

  if (Array.isArray(action?.queries)) {
    args.queries = action.queries.filter((x) => typeof x === "string");
  }

  if (!Object.keys(args).length && typeof item.query === "string") {
    args.query = item.query;
  }

  event = {
    ...timing,
    kind: "web",
    title: Object.hasOwn(titles, name) ? titles[name] : "Web operation",
    arguments: args,
    output: Array.isArray(item.results) ? JSON.stringify(safeArguments(item.results)) : null,
    outputFormat: "json"
  };

  return event;
}

// Pair only unique IDs in the selected thread. No temporal nesting.
export function linkExecutionCalls(events) {
  const calls = new Map();
  const outputs = new Map();

  for (const event of events) {
    if (!event.callId) {
      continue;
    }

    const map = event.kind === "call" ? calls : event.kind === "call_output" ? outputs : null;

    if (!map) {
      continue;
    }

    const key = JSON.stringify([event.threadId, event.callId]);

    map.set(key, map.has(key) ? null : event);
  }

  return events.map((event) => {
    if (event.kind !== "call_output" || !event.callId) {
      return event;
    }

    const key = JSON.stringify([event.threadId, event.callId]);
    const call = calls.get(key);
    const linked = call && outputs.get(key) === event;
    const title = linked && call.title === "Grouped tool call" ? "Group output" : "Tool call output";
    const relatedEventId = linked ? call.id : undefined;

    if (event.relatedEventId === relatedEventId && event.title === title) {
      return event;
    }

    return { ...event, relatedEventId, title };
  });
}

function parseMcpItem(item, timing) {
  let event;

  event = {
    ...timing,
    kind: "mcp",
    toolServer: str(item.server),
    toolName: str(item.tool),
    toolSource: "McpToolCall",
    title: [item.server, item.tool].filter((x) => typeof x === "string").join(" / ") || "MCP tool",
    arguments: safeArguments(item.arguments),
    output: outputText(item.result)
  };

  if (event.output === null && object(item.result?.structuredContent)) {
    event.output = JSON.stringify(safeArguments(item.result.structuredContent));
    event.outputFormat = "json";
  }

  return event;
}

function parseCollaborationItem(item, timing) {
  let event;

  event = {
    ...timing,
    kind: "agent_operation",
    toolName: str(item.tool),
    toolSource: "CollabAgentToolCall",
    title: item.tool === "wait" ? "Wait for agents" : "Agent operation",
    arguments: {
      tool: str(item.tool),
      senderThreadId: str(item.sender_thread_id),
      receiverThreadIds: Array.isArray(item.receiver_thread_ids)
        ? item.receiver_thread_ids.filter((x) => typeof x === "string")
        : [],
      agentStates: object(item.agents_states)
        ? Object.fromEntries(
            Object.entries(item.agents_states).map(([id, state]) => [
              id,
              typeof state === "string" ? state : "[unavailable]"
            ])
          )
        : null
    }
  };

  return event;
}
