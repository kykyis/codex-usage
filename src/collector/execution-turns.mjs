// Lifecycle is separate from the observable execution event stream.
const id = (value) => (typeof value === "string" && value.length && value.trim() === value ? value : null);
const duration = (value) => (Number.isFinite(value) && value >= 0 ? value : null);
const key = (threadId, turnId) => JSON.stringify([threadId, turnId]);

export function parseTurnBoundary(record, ordinal, threadId) {
  const p = record?.payload;

  if (record?.type !== "event_msg" || !["task_started", "task_complete", "turn_aborted"].includes(p?.type)) {
    return null;
  }

  return {
    id: String(ordinal),
    threadId,
    turnId: id(p.turn_id),
    rootTurnId: id(p.root_turn_id),
    type: p.type,
    timestamp: typeof record.timestamp === "string" ? record.timestamp : null,
    durationMs: duration(p.duration_ms),
    ttftMs: duration(p.time_to_first_token_ms),
    modelContextWindow:
      Number.isSafeInteger(p.model_context_window) && p.model_context_window > 0 ? p.model_context_window : null,
    hasError: p.error != null
  };
}
export function indexTurns(boundaries) {
  const index = new Map();

  for (const boundary of boundaries) {
    if (!boundary.turnId) {
      continue;
    }

    const k = key(boundary.threadId, boundary.turnId);

    if (!index.has(k)) {
      index.set(k, { threadId: boundary.threadId, turnId: boundary.turnId, starts: [], terminals: [] });
    }

    const turn = index.get(k);

    (boundary.type === "task_started" ? turn.starts : turn.terminals).push(boundary);
  }

  for (const [k, turn] of index) {
    index.set(k, summarizeTurn(turn));
  }

  return index;
}

// Explicit ownership wins. Only unique call/output pairs can supply missing ownership.
export function turnOwnership(events, index) {
  const owners = new Map(),
    calls = new Map(),
    outputs = new Map();
  const unique = (map, k, event) => map.set(k, map.has(k) ? null : event);

  for (const event of events) {
    const owner = id(event.turnId);

    if (owner && index.has(key(event.threadId, owner)) && !index.get(key(event.threadId, owner)).conflict) {
      owners.set(event.id, owner);
    }

    if (!event.callId) {
      continue;
    }

    const k = key(event.threadId, event.callId);

    if (event.kind === "call") {
      unique(calls, k, event);
    }

    if (event.kind === "call_output") {
      unique(outputs, k, event);
    }
  }

  for (const [k, call] of calls) {
    const output = outputs.get(k);

    if (!call || !output) {
      continue;
    }

    if (call.turnId == null && owners.has(output.id)) {
      owners.set(call.id, owners.get(output.id));
    }

    if (output.turnId == null && owners.has(call.id)) {
      owners.set(output.id, owners.get(call.id));
    }
  }

  return owners;
}

function summarizeTurn(turn) {
  const { starts, terminals } = turn;
  const start = starts.length === 1 ? starts[0] : null;
  const end = terminals.length === 1 ? terminals[0] : null;
  const conflict = starts.length > 1 || terminals.length > 1 || (start && end && Number(start.id) >= Number(end.id));
  const valid = !conflict;

  return {
    threadId: turn.threadId,
    turnId: turn.turnId,
    start: valid ? start : null,
    end: valid ? end : null,
    status: turnStatus(valid, start, end),
    durationMs: valid ? (end?.durationMs ?? null) : null,
    durationSource: valid && end?.durationMs != null ? "explicit" : null,
    ttftMs: valid ? (end?.ttftMs ?? null) : null,
    modelContextWindow: valid ? (start?.modelContextWindow ?? null) : null,
    conflict: Boolean(conflict)
  };
}

function turnStatus(valid, start, end) {
  if (!valid) {
    return "unknown";
  }

  if (end?.type === "turn_aborted") {
    return "aborted";
  }

  if (end?.hasError) {
    return "failed";
  }

  if (end) {
    return "completed";
  }

  return start ? "running" : "unknown";
}
