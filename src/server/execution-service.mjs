import { selectExecutionSource } from "./execution-source.mjs";
import { loadExecutionSnapshot } from "./execution-snapshot.mjs";
import { catalog, uuid, nonemptyLabel, resolveAgentTarget } from "./execution-catalog.mjs";
export { resolveAgentTarget } from "./execution-catalog.mjs";
import { executionProjection, turnProjection, projectionPage } from "./execution-projection.mjs";
import { executionDetail } from "./execution-detail.mjs";
import { unmatchedTerminalSessions } from "../collector/execution-terminal-sessions.mjs";
import { processNavigation } from "../collector/execution-process-references.mjs";
import { discoverSessions } from "../collector/session-discovery.mjs";
import { readExecutionSession } from "../collector/execution-reader.mjs";
import { readStateMetadata } from "../collector/state-metadata.mjs";
import { createIdleResource } from "./idle-resource.mjs";

function listAgents(activeId, files, allowed, metadata, labels) {
  return {
    available: files.has(activeId),
    agents: [...allowed]
      .filter((id) => files.has(id))
      .map((id) => ({
        id,
        role:
          id === activeId
            ? "Root"
            : (labels.get(id) ?? nonemptyLabel(metadata.threads.get(id)?.agent_role) ?? "Subagent")
      }))
  };
}

export function createExecutionService({
  home,
  discover = discoverSessions,
  state = readStateMetadata,
  read = readExecutionSession
} = {}) {
  const cache = createIdleResource(() => ({ snapshot: null, headers: new Map(), duplicate: null }));

  return {
    async read(kind, args, activeId) {
      if (!activeId || !uuid.test(activeId)) {
        return { available: false };
      }

      return cache.use(async (resource) => {
        const { files, allowed, metadata, labels, agentPaths } = await catalog(activeId, resource, {
          home,
          discover,
          state
        });

        if (kind === "agents") {
          return listAgents(activeId, files, allowed, metadata, labels);
        }

        const id = args.agentId ?? activeId;

        if (!allowed.has(id)) {
          return { available: false };
        }

        const candidates = files.get(id);

        if (!candidates?.length) {
          return { available: false, reason: "Missing source" };
        }

        const source = await selectExecutionSource(candidates, id, resource, read);

        if (!source.available) {
          return source;
        }

        const loaded = await loadExecutionSnapshot(source, id, resource, read);

        if (!loaded.available) {
          return loaded;
        }

        const { snapshot } = loaded;

        if (args.generation && args.generation !== snapshot.generation) {
          return { available: false, stale: true };
        }

        if (kind === "detail") {
          return executionDetail(snapshot, args, allowed, files, agentPaths, resolveAgentTarget);
        }

        snapshot.observedSessions ??= unmatchedTerminalSessions(snapshot.terminalSessions, snapshot.events);
        const terminalMetadata = args.parentId
          ? {}
          : {
              observedSessions: snapshot.observedSessions,
              terminalOmitted: snapshot.terminalSessions?.omitted ?? null,
              terminalPollingUnavailable: snapshot.terminalSessions?.pollingUnavailable ?? null
            };

        snapshot.processNavigation ??= processNavigation(snapshot.events);
        const grouped = args.view === "grouped" || args.view === "turn";
        const projection = args.view === "turn" ? turnProjection(snapshot) : executionProjection(snapshot, grouped);
        const page = projectionPage(projection, args, snapshot.processNavigation);

        if (!page.available) {
          return page;
        }

        return {
          ...page,
          generation: snapshot.generation,
          lineage: grouped ? snapshot.generation : snapshot.lineage,
          ...(grouped ? { sourceLineage: snapshot.lineage } : {}),
          ...terminalMetadata,
          gaps: snapshot.gaps
        };
      });
    },
    dispose() {
      cache.dispose();
    }
  };
}
