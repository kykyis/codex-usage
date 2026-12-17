export function sameEvents(incoming, current) {
  const byId = new Map(current.map((event) => [event.id, event]));

  return incoming.every((event) => JSON.stringify(byId.get(event.id)) === JSON.stringify(event));
}
export function mergePages(older, newer) {
  const seen = new Set();

  return [...older, ...newer].filter((event) => {
    if (seen.has(event.id)) {
      return false;
    }

    seen.add(event.id);

    return true;
  });
}

export function mergeRootPage(rows, data, requestedBefore, sameLineage) {
let before;
if (requestedBefore != null) {
  rows = mergePages(data.events, rows);
} else if (sameLineage && rows.length) {
  const incoming = new Map(data.events.map((event) => [event.id, event]));
  const overlap = rows.some((event) => incoming.has(event.id));
  const existing = new Set(rows.map((event) => event.id));

  rows = overlap
    ? [
        ...rows.map((event) => incoming.get(event.id) ?? event),
        ...data.events.filter((event) => !existing.has(event.id))
      ]
    : data.events;

  if (overlap && rows.every((event) => Number.isFinite(Date.parse(event.timestamp)))) {
    rows.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || Number(a.id) - Number(b.id));
  }
} else {
  rows = data.events;
}

before =
  requestedBefore != null
    ? data.nextBefore
    : sameLineage
      ? Math.max(0, data.total - rows.length) || null
      : data.nextBefore;

if (data.total == null) {
  before = data.nextBefore;
}
return { rows, before };
}

export function executionRequest(next, { revision, jumpSerial, agentId, grouped, mode, generation }) {
  const { kind, locateTarget, ...args } = next;

  return {
    execution: true,
    revision,
    kind,
    locateTarget,
    jumpSerial,
    args:
      kind === "agents"
        ? {}
        : {
            ...args,
            ...(agentId ? { agentId } : {}),
            ...(kind === "events" && grouped ? { view: mode } : {}),
            ...(generation && (kind === "detail" || args.before != null || args.parentId || args.targetId)
              ? { generation }
              : {})
          }
  };
}

export function orderedEvents(events, newestFirst) {
  return newestFirst ? [...events].reverse() : events;
}
