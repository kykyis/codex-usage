import { readStateMetadata } from "./state-metadata.mjs";
import { discoverSessions } from "./session-discovery.mjs";
import { readSession } from "./session-reader.mjs";
import { reconcileSessions } from "./session-metadata.mjs";
import { createTokenParser, parseResponseUsage } from "../../dist/src/core/token-parser.js";

// Internal API only. No user-supplied filesystem paths.
export async function collectUsage(home, readCached) {
  const streams = [];
  let readFailures = 0,
    discoveryFailed = false;

  try {
    for await (const file of discoverSessions(home)) {
      const events = [];

      try {
        const result = readCached
          ? await readCached(file)
          : {
              ...(await readSession(file, createTokenParser, (event) => events.push(event), parseResponseUsage)),
              events
            };

        streams.push({ ...result, metadata: result.metadata ? { ...result.metadata } : null });
      } catch {
        // Never expose filesystem paths or raw error messages.
        readFailures++;
      }
    }
  } catch {
    discoveryFailed = true;
  }

  const state = await readStateMetadata(home);

  enrichSessionMetadata(streams, state);
  const snapshot = reconcileSessions(streams);
  const { knownParents, edgeConflicts } = mergeParentEdges(snapshot, state);

  applyAgentFallback(snapshot, knownParents);

  return {
    ...snapshot,
    coverage: { ...snapshot.coverage, readFailures, discoveryFailed, edgeConflicts, stateAvailable: state.available }
  };
}

// Classify only after merging real role evidence and accepted parent edges.
export function applyAgentFallback(snapshot, knownParents) {
  const roles = new Map();

  for (const session of snapshot.sessions) {
    if ((session.isSubagent || knownParents.has(session.id)) && (!session.role || session.role === "Main agent")) {
      session.role = "Subagent (unspecified)";
    }

    if (session.role) {
      roles.set(session.id, session.role);
    }
  }

  for (const event of snapshot.events) {
    const role = roles.get(event.sessionId);

    if (role) {
      event.role = role;
    }
  }
}

function enrichSessionMetadata(streams, state) {
  for (const stream of streams) {
    const meta = stream.metadata;

    if (!meta) {
      continue;
    }

    const row = state.threads.get(meta.id);
    const parent = state.parents.get(meta.id);

    if (parent && !meta.parentId) {
      meta.parentId = parent;
    }

    if (row?.agent_role && (!meta.role || meta.role === "Main agent")) {
      meta.role = row.agent_role;
    } else if (meta.parentId && meta.role === "Main agent") {
      delete meta.role;
    }

    if (!meta.cwd && row?.cwd) {
      meta.cwd = row.cwd;
    }
  }
}

function mergeParentEdges(snapshot, state) {
  const knownParents = new Map(snapshot.edges.map((e) => [e.childId, e.parentId]));
  let edgeConflicts = 0;

  for (const [childId, parentId] of state.parents) {
    if (knownParents.has(childId)) {
      if (knownParents.get(childId) !== parentId) {
        edgeConflicts++;
      }

      continue;
    }

    // Reject cycles rather than attaching unrelated trees.
    const seen = new Set([childId]);
    let cursor = parentId;

    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      cursor = knownParents.get(cursor);
    }

    if (cursor) {
      edgeConflicts++;
      continue;
    }

    knownParents.set(childId, parentId);
    snapshot.edges.push({ childId, parentId });
  }

  return { knownParents, edgeConflicts };
}
