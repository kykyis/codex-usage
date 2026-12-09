import { readStateMetadata } from "./state-metadata.mjs";
import { discoverSessions, readSession } from "./session-reader.mjs";
import { reconcileSessions } from "./session-metadata.mjs";
import { createTokenParser, parseResponseUsage } from "../../dist/src/core/token-parser.js";
import { createSessionIndex } from "../../dist/src/core/session-index.js";
import { aggregateUsage } from "../../dist/src/core/aggregate.js";

// Internal API only. No user-supplied filesystem paths.
export async function collectUsage(home) {
  const streams = [];
  let readFailures = 0, discoveryFailed = false;
  try {
    for await (const file of discoverSessions(home)) {
      const events = [];
      try {
        const result = await readSession(file, createTokenParser, event => events.push(event), parseResponseUsage);
        streams.push({...result, events});
      } catch {
        // Never expose filesystem paths or raw error messages.
        readFailures++;
      }
    }
  } catch { discoveryFailed = true; }
  const state = await readStateMetadata(home);
  for (const stream of streams) {
    const meta = stream.metadata;
    if (!meta) continue;
    const row = state.threads.get(meta.id);
    const parent = state.parents.get(meta.id);
    if (parent && !meta.parentId) meta.parentId = parent;
    if (row?.agent_role && (!meta.role || meta.role === "Main agent")) meta.role = row.agent_role;
    else if (meta.parentId && meta.role === "Main agent") delete meta.role;
    if (!meta.cwd && row?.cwd) meta.cwd = row.cwd;
  }
  const snapshot = reconcileSessions(streams);
  const knownParents=new Map(snapshot.edges.map(e=>[e.childId,e.parentId]));
  let edgeConflicts=0;
  for (const [childId,parentId] of state.parents) {
    if (knownParents.has(childId)) {
      if (knownParents.get(childId)!==parentId) edgeConflicts++;
      continue;
    }
    // Reject cycles rather than attaching unrelated trees.
    const seen=new Set([childId]);
    let cursor=parentId;
    while (cursor && !seen.has(cursor)) { seen.add(cursor); cursor=knownParents.get(cursor); }
    if (cursor) { edgeConflicts++; continue; }
    knownParents.set(childId,parentId);
    snapshot.edges.push({childId,parentId});
  }
  applyAgentFallback(snapshot, knownParents);
  return {...snapshot, coverage:{...snapshot.coverage,readFailures,discoveryFailed,edgeConflicts,stateAvailable:state.available}};
}

// Classify only after merging real role evidence and accepted parent edges.
export function applyAgentFallback(snapshot, knownParents) {
  const roles = new Map();
  for (const session of snapshot.sessions) {
    if ((session.isSubagent || knownParents.has(session.id)) &&
        (!session.role || session.role === "Main agent")) {
      session.role = "Subagent (unspecified)";
    }
    if (session.role) roles.set(session.id, session.role);
  }
  for (const event of snapshot.events) {
    const role = roles.get(event.sessionId);
    if (role) event.role = role;
  }
}

const periods = new Map([
  ["1 hour",3600000],["3 hours",10800000],["12 hours",43200000],
  ["24 hours",86400000],["7 days",604800000],["30 days",2592000000],
  ["1 year",31536000000],["All time",null],
]);

export function queryUsage(snapshot, {scope,period,activeId}, now = Date.now()) {
  if (!["Session","Project","Global"].includes(scope) || !periods.has(period) ||
      !Number.isSafeInteger(now) || now < 1 || (scope !== "Global" && (typeof activeId !== "string" || !activeId))) {
    throw new RangeError("Invalid usage query");
  }
  const index = createSessionIndex(snapshot.sessions,snapshot.edges);
  const selection = index.select(scope,activeId);
  const coverage = snapshot.coverage;
  if (!selection.available || coverage.discoveryFailed && snapshot.sessions.length === 0) {
    return {available:false,coverage};
  }
  const duration = periods.get(period);
  let start = duration === null ? now-1 : now-duration;
  if (duration === null) {
    for (const event of snapshot.events) {
      if (selection.ids.has(event.sessionId) && event.timestamp < start) start=event.timestamp;
    }
  }
  const bucketCount = period === "1 hour" || period === "3 hours" ? 12 : period === "12 hours" ? 18 : 24;
  const stats = aggregateUsage(snapshot.events,selection.ids,start,now,bucketCount);
  return {available:true,coverage,...stats,context:scope==="Session"?snapshot.contexts?.get(activeId)??null:null,updatedAt:now};
}
