export type Scope = "Session" | "Project" | "Global";

export interface SessionMetadata {
  readonly id: string;
  readonly projectId?: string;
  readonly role?: string;
}
export interface AgentEdge {
  readonly parentId: string;
  readonly childId: string;
}
export interface ScopeSelection {
  readonly ids: ReadonlySet<string>;
  readonly available: boolean;
}

/** Pure index over normalized metadata. Project IDs must be resolved by the source adapter. */
export function createSessionIndex(sessions: readonly SessionMetadata[], edges: readonly AgentEdge[]) {
  const { byId, children, parents } = indexMetadata(sessions, edges);

  function descendants(roots: Iterable<string>): Set<string> {
    const seen = new Set<string>();
    const pending = [...roots];

    while (pending.length) {
      const id = pending.pop();

      if (id === undefined || seen.has(id)) {
        continue;
      }

      seen.add(id);

      for (const child of children.get(id) ?? []) {
        pending.push(child);
      }
    }

    return seen;
  }
  function projectOf(id: string): string | undefined {
    const seen = new Set<string>();
    const pending = [id];
    const projects = new Set<string>();

    while (pending.length) {
      const next = pending.pop();

      if (next === undefined || seen.has(next)) {
        continue;
      }

      seen.add(next);
      const project = byId.get(next)?.projectId;

      if (project) {
        projects.add(project);
        continue;
      }

      for (const parent of parents.get(next) ?? []) {
        pending.push(parent);
      }
    }

    return projects.size === 1 ? projects.values().next().value : undefined;
  }
  function select(scope: Scope, activeId: string): ScopeSelection {
    if (scope === "Global") {
      return { ids: descendants(byId.keys()), available: true };
    }

    if (scope === "Session") {
      return { ids: descendants([activeId]), available: byId.has(activeId) || children.has(activeId) };
    }

    const project = projectOf(activeId);

    if (!project) {
      return { ids: new Set(), available: false };
    }

    const ids = new Set<string>();

    for (const id of descendants(byId.keys())) {
      if (projectOf(id) === project) {
        ids.add(id);
      }
    }

    return { ids, available: true };
  }
  function roleOf(id: string): string {
    return byId.get(id)?.role?.trim() || "Unknown";
  }

  return { select, roleOf, projectOf };
}

function indexMetadata(sessions: readonly SessionMetadata[], edges: readonly AgentEdge[]) {
  const byId = new Map<string, SessionMetadata>();
  const children = new Map<string, Set<string>>();
  const parents = new Map<string, Set<string>>();

  for (const session of sessions) {
    if (!session.id || byId.has(session.id)) {
      throw new Error("Missing or duplicate session ID");
    }

    byId.set(session.id, { ...session });
  }

  for (const { parentId, childId } of edges) {
    if (!parentId || !childId) {
      throw new Error("Missing agent edge ID");
    }

    if (!children.has(parentId)) {
      children.set(parentId, new Set());
    }

    if (!parents.has(childId)) {
      parents.set(childId, new Set());
    }

    children.get(parentId)?.add(childId);
    parents.get(childId)?.add(parentId);
  }

  return { byId, children, parents };
}
