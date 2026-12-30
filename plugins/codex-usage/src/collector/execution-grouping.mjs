// Pure projection of recorded events. Never infer across threads.
const key = (thread, id) => JSON.stringify([thread, id]);

import { codeModeOperation as name } from "../shared/tool-catalog.mjs";
const time = (event) => Date.parse(event.timestamp);
const valid = Number.isFinite;
const CELL_GRACE_MS = 100;
const terminal = (state) => ["completed", "failed", "terminated", "cancelled", "timed out"].includes(state);

function unique(map, k, value) {
  map.set(k, map.has(k) ? null : value);
}
export function groupExecution(events) {
  const calls = new Map(),
    outputs = new Map(),
    items = new Map();
  const relations = new Map();
  const operations = events.filter((e) => ["shell", "mcp", "file_change"].includes(e.kind));

  for (const e of events) {
    if (e.callId && e.kind === "call") {
      unique(calls, key(e.threadId, e.callId), e);
    }

    if (e.callId && e.kind === "call_output") {
      unique(outputs, key(e.threadId, e.callId), e);
    }
  }

  for (const e of operations) {
    if (e.itemId) {
      unique(items, key(e.threadId, e.itemId), e);
    }
  }

  const groups = collectGroups(events, calls, outputs, relations);

  linkOperations(operations, items, calls, groups, relations);

  return { groups, relations };
}

function attach(relations, group, event, relation) {
  relations.set(event.id, { parentId: group.id, relation });
}

function collectGroups(events, calls, outputs, relations) {
  const groups = [];
  const cells = new Map();
  const ordered = events.slice().sort((a, b) => Number(a.id) - Number(b.id));
  const pending = new Map();

  for (const e of ordered) {
    if (!e.callId) {
      continue;
    }

    const k = key(e.threadId, e.callId);

    if (e.kind === "call" && calls.get(k) === e) {
      if (name(e) === "exec") {
        const group = {
          id: e.id,
          threadId: e.threadId,
          start: time(e),
          end: null,
          state: "unknown",
          cellId: null,
          intervals: []
        };

        groups.push(group);
        pending.set(k, { group, call: e });
      } else if (name(e) === "wait" && e.waitCellId) {
        const candidates = cells.get(key(e.threadId, e.waitCellId)) ?? [];
        const running = candidates.filter((g) => g.state === "running");

        if (running.length === 1) {
          const group = running[0];

          pending.set(k, { group, call: e });
          attach(relations, group, e, candidates.length === 1 ? "exact_cell" : "inferred_lifecycle");
        }
      }
    } else if (e.kind === "call_output" && outputs.get(k) === e) {
      const pair = pending.get(k);

      if (!pair) {
        continue;
      }

      pending.delete(k);
      applyCallOutput(pair, e, cells, relations);
    }
  }

  return groups;
}

function linkOperations(operations, items, calls, groups, relations) {
  const activeByThread = createGroupSweep(groups);

  const sortedOperations = operations.slice().sort((a, b) => (a.startedAt ?? Infinity) - (b.startedAt ?? Infinity));

  for (const e of sortedOperations) {
    const k = key(e.threadId, e.itemId);
    const direct = e.itemId && items.get(k) === e ? calls.get(k) : null;

    if (direct && !["exec", "wait"].includes(name(direct))) {
      relations.set(e.id, { parentId: null, relation: "direct" });
      continue;
    }

    const start = e.startedAt;
    const cursor = activeByThread.get(e.threadId);
    const candidates = activeCandidates(cursor, start);
    const { matches, relation } = matchGroups(candidates, start);

    if (matches.length === 1) {
      const g = matches[0];

      attach(relations, g, e, relation);

      if (valid(e.completedAt) && e.completedAt > g.end) {
        relations.get(e.id).lateCompletion = terminal(g.state) ? "after_terminal" : "after_observation";
      }
    } else {
      relations.set(e.id, { parentId: null, relation: matches.length ? "ambiguous" : "unlinked" });
    }
  }
}

function createGroupSweep(groups) {
  const byThread = new Map();

  for (const g of groups) {
    if (!valid(g.start) || !valid(g.end) || g.end < g.start) {
      continue;
    }

    if (!byThread.has(g.threadId)) {
      byThread.set(g.threadId, []);
    }

    byThread.get(g.threadId).push(g);
  }

  // Sweep starts in chronological order; retain only intervals within grace.
  const activeByThread = new Map();

  for (const [thread, list] of byThread) {
    list.sort((a, b) => a.start - b.start);
    activeByThread.set(thread, { list, index: 0, active: [] });
  }

  return activeByThread;
}

function activeCandidates(cursor, start) {
  let candidates = [];

  if (valid(start) && cursor) {
    cursor.active = cursor.active.filter((g) => g.end + CELL_GRACE_MS >= start);

    while (cursor.index < cursor.list.length && cursor.list[cursor.index].start <= start) {
      const group = cursor.list[cursor.index++];

      if (group.end + CELL_GRACE_MS >= start) {
        cursor.active.push(group);
      }
    }

    candidates = cursor.active;
  }

  return candidates;
}

function matchGroups(candidates, start) {
  const full = candidates.filter((g) => g.start <= start && start <= g.end);
  let matches = full,
    relation = "inferred_cell";

  if (full.length > 1) {
    const immediate = full.filter((g) => g.intervals.some(([a, b]) => a <= start && start <= b));

    if (immediate.length === 1) {
      matches = immediate;
      relation = "inferred_priority";
    }
  } else if (full.length === 0) {
    matches = candidates.filter((g) => g.start <= start && start <= g.end + CELL_GRACE_MS);
    relation = "inferred_grace";
  }

  return { matches, relation };
}

function applyCallOutput(pair, e, cells, relations) {
  const { group, call } = pair;
  const start = time(call),
    end = time(e),
    header = e.cellHeader;

  if (header?.cellId && group.cellId && header.cellId !== group.cellId) {
    relations.delete(call.id);

    return;
  }

  if (valid(start) && valid(end) && end >= start) {
    group.intervals.push([start, end]);
    group.end = Math.max(group.end ?? end, end);
  }

  group.state = header?.state ?? "unknown";

  if (header?.cellId && !group.cellId) {
    group.cellId = header.cellId;
    const ck = key(e.threadId, header.cellId);

    if (!cells.has(ck)) {
      cells.set(ck, []);
    }

    cells.get(ck).push(group);
  }

  attach(relations, group, e, "exact_call");
}
