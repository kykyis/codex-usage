import { recordValue } from "./execution-values.js";
import type { ExecutionEvent } from "./execution-event.js";
import type { TurnBoundary, TurnLifecycle, TurnStatus } from "./execution-turn-model.js";

interface TurnAccumulator {
  threadId: string;
  turnId: string;
  starts: TurnBoundary[];
  terminals: TurnBoundary[];
}

// Lifecycle is separate from the observable execution event stream.
const id = (value: unknown) => (typeof value === "string" && value.length && value.trim() === value ? value : null);
const duration = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null);
const key = (threadId: string, turnId: string) => JSON.stringify([threadId, turnId]);

export function parseTurnBoundary(raw: unknown, ordinal: number, threadId: string): TurnBoundary | null {
  const record = recordValue(raw);
  const p = recordValue(record?.payload);

  if (
    record?.type !== "event_msg" ||
    (p?.type !== "task_started" && p?.type !== "task_complete" && p?.type !== "turn_aborted")
  ) {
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
      typeof p.model_context_window === "number" &&
      Number.isSafeInteger(p.model_context_window) &&
      p.model_context_window > 0
        ? p.model_context_window
        : null,
    hasError: p.error != null
  };
}
export function indexTurns(boundaries: readonly TurnBoundary[]): Map<string, TurnLifecycle> {
  const index = new Map<string, TurnAccumulator>();

  for (const boundary of boundaries) {
    if (!boundary.turnId) {
      continue;
    }

    const k = key(boundary.threadId, boundary.turnId);

    let turn = index.get(k);

    if (!turn) {
      turn = { threadId: boundary.threadId, turnId: boundary.turnId, starts: [], terminals: [] };
      index.set(k, turn);
    }

    (boundary.type === "task_started" ? turn.starts : turn.terminals).push(boundary);
  }

  return new Map([...index].map(([k, turn]) => [k, summarizeTurn(turn)]));
}

// Explicit ownership wins. Only unique call/output pairs can supply missing ownership.
export function turnOwnership(events: readonly ExecutionEvent[], index: ReadonlyMap<string, TurnLifecycle>) {
  const owners = new Map<string, string>(),
    calls = new Map<string, ExecutionEvent | null>(),
    outputs = new Map<string, ExecutionEvent | null>();
  const unique = (map: Map<string, ExecutionEvent | null>, k: string, event: ExecutionEvent) =>
    map.set(k, map.has(k) ? null : event);

  for (const event of events) {
    const owner = id(event.turnId);

    if (owner && index.get(key(event.threadId, owner))?.conflict === false) {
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

    const outputOwner = owners.get(output.id);

    if (call.turnId == null && outputOwner !== undefined) {
      owners.set(call.id, outputOwner);
    }

    const callOwner = owners.get(call.id);

    if (output.turnId == null && callOwner !== undefined) {
      owners.set(output.id, callOwner);
    }
  }

  return owners;
}

function summarizeTurn(turn: TurnAccumulator): TurnLifecycle {
  const { starts, terminals } = turn;
  const start = uniqueBoundary(starts);
  const end = uniqueBoundary(terminals);
  const conflict = starts.length > 1 || terminals.length > 1 || reversedBoundaries(start, end);
  const validStart = conflict ? null : start;
  const validEnd = conflict ? null : end;

  return {
    threadId: turn.threadId,
    turnId: turn.turnId,
    start: validStart,
    end: validEnd,
    status: turnStatus(!conflict, validStart, validEnd),
    durationMs: validEnd?.durationMs ?? null,
    durationSource: validEnd?.durationMs != null ? "explicit" : null,
    ttftMs: validEnd?.ttftMs ?? null,
    modelContextWindow: validStart?.modelContextWindow ?? null,
    conflict
  };
}

function reversedBoundaries(start: TurnBoundary | null, end: TurnBoundary | null): boolean {
  return start !== null && end !== null && Number(start.id) >= Number(end.id);
}

function turnStatus(valid: boolean, start: TurnBoundary | null, end: TurnBoundary | null): TurnStatus {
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

function uniqueBoundary(boundaries: readonly TurnBoundary[]): TurnBoundary | null {
  return boundaries.length === 1 ? (boundaries[0] ?? null) : null;
}
