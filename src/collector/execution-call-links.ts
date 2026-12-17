import type { ExecutionEvent } from "./execution-event.js";

// Pair only unique IDs in the selected thread. No temporal nesting.
export function linkExecutionCalls(events: readonly ExecutionEvent[]): ExecutionEvent[] {
  const calls = new Map<string, ExecutionEvent | null>();
  const outputs = new Map<string, ExecutionEvent | null>();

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
    const linked = call != null && outputs.get(key) === event;
    const title = linked && call.title === "Grouped tool call" ? "Group output" : "Tool call output";
    const relatedEventId = linked ? call.id : undefined;

    if (event.relatedEventId === relatedEventId && event.title === title) {
      return event;
    }

    return { ...event, relatedEventId, title };
  });
}

