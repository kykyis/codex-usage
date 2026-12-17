import { parseTurnBoundary } from "./execution-turns.mjs";
import { observeTerminalSessions } from "./execution-terminal-sessions.mjs";
import { readSessionLines } from "./session-reader.mjs";
import { parseExecutionRecord, linkExecutionCalls } from "./execution-parser.mjs";
import { extractSessionMetadata } from "./session-metadata.mjs";

// Internal file descriptor from allowlisted discovery only.
export async function readExecutionSession(
  file,
  expectedThreadId,
  previous,
  { maxBytes = 128 * 1024 * 1024, onBytes = () => {} } = {}
) {
  let terminalSessions = previous?.terminalSessions ?? null;
  let metadata = previous?.metadata ?? null;
  let ordinal = previous?.ordinal ?? 0;
  let gaps = previous?.gaps ?? 0;
  let decodedBytes = previous?.decodedBytes ?? 0;
  const events = previous ? previous.events.slice() : [];
  const previousCount = events.length;
  const turnBoundaries = previous?.turnBoundaries?.slice() ?? [];
  const offset = await readSessionLines(
    file,
    (line) => {
      ordinal++;
      decodedBytes += Buffer.byteLength(line) + 1;

      if (decodedBytes > maxBytes) {
        throw new Error("Execution read limit exceeded");
      }

      let record;

      try {
        record = JSON.parse(line);
      } catch {
        gaps++;

        return;
      }

      if (record?.type === "session_meta") {
        const next = extractSessionMetadata(record.payload);

        if (!next || (metadata && metadata.id !== next.id)) {
          throw new Error("Conflicting session metadata");
        }

        metadata = next;

        if (metadata.id !== expectedThreadId) {
          throw new Error("Unexpected session identity");
        }

        return;
      }

      terminalSessions = observeTerminalSessions(terminalSessions, record, ordinal);
      const boundary = parseTurnBoundary(record, ordinal, expectedThreadId);

      if (boundary) {
        turnBoundaries.push(boundary);
      }

      const event = parseExecutionRecord(record, ordinal, expectedThreadId);

      if (event) {
        events.push(event);
      }
    },
    previous ? { offset: previous.offset } : undefined,
    onBytes,
    { maxDecodedBytes: maxBytes }
  );

  if (!metadata || metadata.id !== expectedThreadId) {
    throw new Error("Missing session identity");
  }

  // Unknown timestamps retain their recorded position relative to each other.
  // Sort known timestamps without inventing timestamps for unknown records.
  const appended = events.slice(previousCount);

  if (previous && appended.length === 0) {
    return { turnBoundaries, terminalSessions, metadata, events: previous.events, offset, gaps, ordinal, decodedBytes };
  }

  // Reuse immutable event objects; only linked outputs need a new object.
  const ordered = orderExecutionEvents(events);

  return {
    turnBoundaries,
    terminalSessions,
    metadata,
    events: linkExecutionCalls(ordered),
    offset,
    gaps,
    ordinal,
    decodedBytes
  };
}

function orderExecutionEvents(events) {
  const known = events.filter((e) => Number.isFinite(Date.parse(e.timestamp)));

  known.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || Number(a.id) - Number(b.id));
  let index = 0;
  return events.map((e) => (Number.isFinite(Date.parse(e.timestamp)) ? known[index++] : e));
}
