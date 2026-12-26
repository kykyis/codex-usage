import { processId } from "./execution-parser.mjs";
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

export function observeTerminalSessions(previous, record, ordinal) {
  if (record?.type === "compacted") {
    return null;
  }

  if (record?.type !== "world_state") {
    return previous;
  }

  const p = record.payload;

  if (!object(p?.state) || typeof p.full !== "boolean") {
    return previous;
  }

  const section = p.state.command_sessions;

  if (section === undefined && !p.full) {
    return previous;
  }

  if (!object(section)) {
    return null;
  }

  return terminalSnapshot(previous, p, section, record, ordinal);
}

function terminalSnapshot(previous, p, section, record, ordinal) {
  const sessions = new Map(p.full ? [] : (previous?.sessions ?? []));

  applySessionPatch(sessions, section, record, ordinal);

  const omitted = patchField(section, "omitted", p.full, previous?.omitted, validOmitted);
  const pollingUnavailable = patchField(
    section,
    "polling_unavailable",
    p.full,
    previous?.pollingUnavailable,
    (value) => typeof value === "boolean"
  );

  return { sessions, omitted, pollingUnavailable };
}
export function unmatchedTerminalSessions(state, events) {
  if (!state) {
    return [];
  }

  const counts = new Map();

  for (const e of events) {
    if (e.kind === "shell" && e.processId != null) {
      counts.set(e.processId, (counts.get(e.processId) ?? 0) + 1);
    }
  }

  return [...state.sessions.values()]
    .filter((s) => counts.get(s.processId) !== 1)
    .map((s) => (counts.has(s.processId) ? { ...s, status: null } : s))
    .slice(0, 16);
}

function applySessionPatch(sessions, section, record, ordinal) {
  if (section.sessions === null) {
    sessions.clear();
  } else if (object(section.sessions)) {
    for (const [key, value] of Object.entries(section.sessions)) {
      const id = processId(key);

      if (id === null) {
        continue;
      }

      if (!object(value)) {
        sessions.delete(id);
        continue;
      }

      if (Object.hasOwn(value, "session_id") && processId(value.session_id) !== id) {
        sessions.delete(id);
        continue;
      }

      const old = sessions.get(id);
      const status = Object.hasOwn(value, "status")
        ? ["Running", "Exited"].includes(value.status)
          ? value.status
          : null
        : (old?.status ?? null);

      sessions.set(id, {
        processId: id,
        status,
        ordinal,
        timestamp: typeof record.timestamp === "string" ? record.timestamp : null
      });
    }
  } else if (Object.hasOwn(section, "sessions")) {
    sessions.clear();
  }
}

function validOmitted(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function patchField(section, key, full, previous, validate) {
  if (Object.hasOwn(section, key)) {
    return validate(section[key]) ? section[key] : null;
  }

  return full ? null : (previous ?? null);
}
