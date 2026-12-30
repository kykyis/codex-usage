// Provisional JSONL schema adapter. Unknown source variants stay unknown.
const nonempty = (value) => (typeof value === "string" && value.trim() !== "" ? value : undefined);

export function extractSessionMetadata(payload) {
  const id = nonempty(payload?.id);

  if (!id) {
    return null;
  }

  const metadata = { id };
  const cwd = nonempty(payload.cwd);

  if (cwd) {
    metadata.cwd = cwd;
  }

  applyAgentMetadata(metadata, payload);

  return metadata;
}

function applyAgentMetadata(metadata, payload) {
  const { id } = metadata;
  const subagent = payload.source?.subagent;
  const spawn = subagent?.thread_spawn;
  const parentId = nonempty(payload.parent_thread_id) ?? nonempty(spawn?.parent_thread_id);
  const role = nonempty(payload.agent_role) ?? nonempty(spawn?.agent_role) ?? nonempty(subagent?.other);

  if (parentId && parentId !== id) {
    metadata.parentId = parentId;
  }

  if (subagent != null || metadata.parentId) {
    metadata.isSubagent = true;
  }

  applyAgentRole(metadata, role, parentId, payload.source);
}

// Select one complete normalized stream per thread. Identical prefixes are
// safe to reconcile; divergent histories are excluded, never summed.
export function reconcileSessions(streams) {
  const groups = new Map();
  let missing = 0;

  for (const stream of streams) {
    if (!stream.metadata?.id) {
      missing++;
      continue;
    }

    const group = groups.get(stream.metadata.id) ?? [];

    group.push(stream);
    groups.set(stream.metadata.id, group);
  }

  const sessions = [],
    edges = [],
    events = [],
    contexts = new Map();
  let conflicts = 0,
    gaps = missing;
  const same = (a, b) =>
    a.timestamp === b.timestamp &&
    ["input", "cached", "output", "reasoning", "total"].every((k) => a.tokens[k] === b.tokens[k]);

  for (const group of groups.values()) {
    group.sort((a, b) => b.events.length - a.events.length || a.gaps - b.gaps);
    const chosen = group[0];

    if (!compatibleCopies(group, chosen, same)) {
      conflicts++;
      continue;
    }

    const meta = mergeMetadata(group, chosen);

    sessions.push({
      id: meta.id,
      ...(meta.cwd && !meta.parentId ? { projectId: meta.cwd } : {}),
      ...(meta.role ? { role: meta.role } : {}),
      ...(group.some((s) => s.metadata.isSubagent) ? { isSubagent: true } : {})
    });

    if (meta.parentId) {
      edges.push({ parentId: meta.parentId, childId: meta.id });
    }

    gaps += appendReconciledEvents(events, group, chosen, meta);

    // A longer copy may invalidate an older context after compaction.
    const latest = group.filter((s) => s.events.length === chosen.events.length);

    if (chosen.context && latest.every((s) => JSON.stringify(s.context) === JSON.stringify(chosen.context))) {
      contexts.set(meta.id, chosen.context);
    }

    gaps += chosen.gaps;
  }

  return { sessions, edges, events, contexts, coverage: { missing, conflicts, gaps, complete: false } };
}

function appendReconciledEvents(events, group, chosen, meta) {
  let gaps = 0;

  for (const [i, event] of chosen.events.entries()) {
    const models = new Set(group.map((s) => s.events[i]?.model).filter(Boolean));

    if (models.size > 1) {
      gaps++;
    }

    events.push({
      ...event,
      model: models.size === 1 ? [...models][0] : undefined,
      ...(meta.role ? { role: meta.role } : {})
    });
  }

  return gaps;
}

function compatibleCopies(group, chosen, same) {
  const compatible = group.every(
    (s) =>
      ["cwd", "parentId", "role"].every(
        (k) => !s.metadata[k] || !chosen.metadata[k] || s.metadata[k] === chosen.metadata[k]
      ) && s.events.every((e, i) => same(e, chosen.events[i]))
  );

  // Also reject conflicting values when the chosen stream lacks metadata.
  return (
    compatible &&
    ["cwd", "parentId", "role"].every((k) => new Set(group.map((s) => s.metadata[k]).filter(Boolean)).size <= 1)
  );
}

function mergeMetadata(group, chosen) {
  const meta = { ...chosen.metadata };

  for (const s of group) {
    for (const k of ["cwd", "parentId", "role"]) {
      if (!meta[k] && s.metadata[k]) {
        meta[k] = s.metadata[k];
      }
    }
  }

  return meta;
}

function applyAgentRole(metadata, role, parentId, source) {
  if (role) {
    metadata.role = role;
  } else if (!parentId && ["cli", "vscode", "appServer"].includes(source)) {
    metadata.role = "Main agent";
  }
}
