import { catalog, uuid, nonemptyLabel, resolveAgentTarget, fileSignature } from "./execution-catalog.mjs";
export { resolveAgentTarget } from "./execution-catalog.mjs";
import { executionProjection, turnProjection, projectionPage } from "./execution-projection.mjs";
import { executionDetail } from "./execution-detail.mjs";
import { unmatchedTerminalSessions } from "../collector/execution-terminal-sessions.mjs";
import { processNavigation } from "../collector/execution-process-references.mjs";
import { discoverSessions } from "../collector/session-discovery.mjs";
import { readExecutionSession } from "../collector/execution-reader.mjs";
import { readStateMetadata } from "../collector/state-metadata.mjs";
import { createIdleResource } from "./idle-resource.mjs";
import { constants } from "node:fs";
import { stat, open, realpath } from "node:fs/promises";
import { randomUUID, createHash } from "node:crypto";

// Check a bounded prefix and the previous complete-record boundary before append reuse.
async function fingerprint(file, offset) {
  if ((await realpath(file.path)) !== file.path) {
    throw new Error("Unsafe session file");
  }

  const handle = await open(file.path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);

  try {
    if (!(await handle.stat()).isFile()) {
      throw new Error("Unsafe session file");
    }

    const hash = createHash("sha256");

    for (const start of new Set([0, Math.max(0, offset - 4096)])) {
      const buffer = Buffer.alloc(Math.min(4096, Math.max(0, offset - start)));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);

      if (bytesRead !== buffer.length) {
        return null;
      }

      hash.update(buffer);
    }

    return hash.digest("hex");
  } finally {
    await handle.close();
  }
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
        const { files, allowed, metadata, labels, agentPaths } = await catalog(activeId, resource, { home, discover, state });

        if (kind === "agents") {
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

        const id = args.agentId ?? activeId;

        if (!allowed.has(id)) {
          return { available: false };
        }

        const candidates = files.get(id);

        if (!candidates?.length) {
          return { available: false, reason: "Missing source" };
        }

        let file = candidates[0];
        let reconciled, reconciledSignature;

        // Reconcile only exact normalized prefixes, never combine divergent streams.
        if (candidates.length > 1) {
          const signatures = await Promise.all(
            candidates.map(async (candidate) => fileSignature(candidate, await stat(candidate.path)))
          );
          const key = JSON.stringify(signatures.sort());

          if (resource.duplicate?.key === key && resource.duplicate.id === id) {
            file = candidates.find((candidate) => candidate.path === resource.duplicate.path);
          } else {
            let chosen = null;

            for (const candidate of candidates) {
              const info = await stat(candidate.path);

              if (info.size > 128 * 1024 * 1024 || (candidate.path.endsWith(".zst") && info.size > 16 * 1024 * 1024)) {
                return { available: false, reason: "Duplicate source exceeds read limit" };
              }

              const current = await read(candidate, id);

              if (fileSignature(candidate, info) !== fileSignature(candidate, await stat(candidate.path))) {
                return { available: false, reason: "Session changed during read" };
              }

              if (chosen) {
                const a = chosen.result,
                  b = current;
                const shorter = a.events.length <= b.events.length ? a : b;
                const longer = shorter === a ? b : a;
                const canonical = (event) =>
                  JSON.stringify({
                    ...event,
                    relatedEventId: undefined,
                    title: event.kind === "call_output" ? "Tool call output" : event.title
                  });

                if (
                  a.gaps ||
                  b.gaps ||
                  ["parentId", "role", "cwd"].some(
                    (k) => a.metadata[k] && b.metadata[k] && a.metadata[k] !== b.metadata[k]
                  ) ||
                  !shorter.events.every((event, i) => canonical(event) === canonical(longer.events[i]))
                ) {
                  return { available: false, reason: "Conflicting duplicate sources" };
                }

                if (b.events.length > a.events.length) {
                  chosen = { file: candidate, result: b };
                }
              } else {
                chosen = { file: candidate, result: current };
              }
            }

            file = chosen.file;
            const finalSignatures = await Promise.all(
              candidates.map(async (candidate) => fileSignature(candidate, await stat(candidate.path)))
            );

            if (JSON.stringify(finalSignatures.sort()) !== key) {
              return { available: false, reason: "Session changed during read" };
            }

            reconciled = chosen.result;
            reconciledSignature = finalSignatures.find((value) => JSON.parse(value)[0] === file.path);
            resource.duplicate = { key, id, path: file.path };
          }
        }

        const info = await stat(file.path);
        const signature = fileSignature(file, info);

        if (reconciled && reconciledSignature !== signature) {
          return { available: false, reason: "Session changed during read" };
        }

        let snapshot = resource.snapshot;

        if (!snapshot || snapshot.id !== id || snapshot.signature !== signature) {
          const identity = JSON.stringify([file.path, info.dev, info.ino]);
          const append =
            snapshot?.id === id &&
            snapshot.identity === identity &&
            !file.path.endsWith(".zst") &&
            info.size > snapshot.size &&
            snapshot.fingerprint &&
            snapshot.fingerprint === (await fingerprint(file, snapshot.offset));

          // Avoid retaining arbitrarily large selected histories in the panel process.
          if (info.size > 128 * 1024 * 1024 || (file.path.endsWith(".zst") && info.size > 16 * 1024 * 1024)) {
            resource.snapshot = null;

            return { available: false, reason: "Session exceeds execution read limit" };
          }

          let result;

          try {
            result = reconciled ?? (await read(file, id, append ? snapshot : undefined));
          } catch (error) {
            if (error.message === "Execution read limit exceeded") {
              resource.snapshot = null;

              return { available: false, reason: "Session exceeds execution read limit" };
            }

            throw error;
          }

          const after = await stat(file.path);

          if (
            after.dev !== info.dev ||
            after.ino !== info.ino ||
            after.size !== info.size ||
            after.mtimeMs !== info.mtimeMs ||
            after.ctimeMs !== info.ctimeMs
          ) {
            return { available: false, reason: "Session changed during read" };
          }

          const stablePrefix =
            append &&
            !reconciled &&
            snapshot.events.length <= result.events.length &&
            snapshot.events.every((event, i) => event === result.events[i]);

          snapshot = {
            id,
            signature,
            identity,
            size: info.size,
            generation: randomUUID(),
            lineage: stablePrefix ? snapshot.lineage : randomUUID(),
            ...result,
            fingerprint: file.path.endsWith(".zst") ? null : await fingerprint(file, result.offset)
          };
          resource.snapshot = snapshot;
        }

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
