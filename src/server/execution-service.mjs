import { executionProjection, turnProjection, projectionPage } from "./execution-projection.mjs";
import { executionDetail } from "./execution-detail.mjs";
import { unmatchedTerminalSessions } from "../collector/execution-terminal-sessions.mjs";
import { processNavigation } from "../collector/execution-process-references.mjs";
import { discoverSessions } from "../collector/session-discovery.mjs";
import { readSessionLines } from "../collector/session-reader.mjs";
import { extractSessionMetadata } from "../collector/session-metadata.mjs";
import { readExecutionSession } from "../collector/execution-reader.mjs";
import { readStateMetadata } from "../collector/state-metadata.mjs";
import { createIdleResource } from "./idle-resource.mjs";
import { constants } from "node:fs";
import { basename } from "node:path";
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

const fileSignature = (file, info) =>
  JSON.stringify([file.path, info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs]);

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const nonemptyLabel = (value) => (typeof value === "string" && value.trim() ? value.trim() : undefined);

function agentLabel(header, meta) {
  const sub = header?.source?.subagent;
  const spawn = sub?.thread_spawn;

  if (sub?.other === "guardian") {
    return "Guardian";
  }

  const path = nonemptyLabel(header?.agent_path) ?? nonemptyLabel(spawn?.agent_path);
  const leaf = path?.split("/").filter(Boolean).at(-1);

  if (leaf && leaf !== "root") {
    return leaf[0].toUpperCase() + leaf.slice(1);
  }

  return nonemptyLabel(header?.agent_nickname) ?? nonemptyLabel(spawn?.agent_nickname) ?? nonemptyLabel(meta?.role);
}

export function resolveAgentTarget(target, allowed, files, agentPaths) {
  if (typeof target !== "string" || !target) {
    return null;
  }

  if (uuid.test(target)) {
    return allowed.has(target) && files.has(target) ? target : null;
  }

  const matches = [...allowed].filter(
    (id) =>
      files.has(id) &&
      agentPaths.has(id) &&
      (target.startsWith("/") ? agentPaths.get(id) === target : agentPaths.get(id).split("/").at(-1) === target)
  );

  return matches.length === 1 ? matches[0] : null;
}

export function createExecutionService({
  home,
  discover = discoverSessions,
  state = readStateMetadata,
  read = readExecutionSession
} = {}) {
  const cache = createIdleResource(() => ({ snapshot: null, headers: new Map(), duplicate: null }));

  async function catalog(activeId, resource) {
    const metadata = await state(home);
    const files = new Map();

    for await (const file of discover(home)) {
      const id = basename(file.path).match(/([0-9a-f-]{36})\.jsonl(?:\.zst)?$/i)?.[1];

      if (!id || !uuid.test(id)) {
        continue;
      }

      const group = files.get(id) ?? [];

      group.push(file);
      files.set(id, group);
    }

    const parents = new Map(metadata.parents);
    const labels = new Map();
    const agentPaths = new Map();
    const seen = new Set();

    for (const [id, candidates] of files) {
      const evidence = [];

      for (const file of candidates) {
        seen.add(file.path);

        try {
          const info = await stat(file.path);
          const key = fileSignature(file, info);
          let entry = resource.headers.get(file.path);

          if (!entry || entry.key !== key) {
            let header;

            await readSessionLines(
              file,
              (line) => {
                const record = JSON.parse(line);

                if (record.type === "session_meta") {
                  header = record.payload;
                }
              },
              undefined,
              () => {},
              { firstLineOnly: true, maxDecodedBytes: 2 * 1024 * 1024 }
            );
            const meta = extractSessionMetadata(header);

            entry = {
              key,
              meta,
              label: agentLabel(header, meta),
              agentPath:
                nonemptyLabel(header?.agent_path) ?? nonemptyLabel(header?.source?.subagent?.thread_spawn?.agent_path)
            };

            if (fileSignature(file, await stat(file.path)) !== key) {
              continue;
            }

            if (meta) {
              resource.headers.set(file.path, entry);
            }
          }

          if (entry.meta?.id === id) {
            evidence.push(entry);
          }
        } catch {
          /* unreadable header is not ancestry evidence */
        }
      }

      const explicit = new Set(evidence.map((e) => e.meta.parentId).filter(Boolean));

      if (parents.has(id)) {
        explicit.add(parents.get(id));
      }

      if (explicit.size > 1) {
        parents.delete(id);
      } else if (explicit.size === 1) {
        parents.set(id, [...explicit][0]);
      }

      const names = new Set(evidence.map((e) => e.label).filter(Boolean));

      if (names.size === 1) {
        labels.set(id, [...names][0]);
      }

      const paths = new Set(evidence.map((e) => e.agentPath).filter(Boolean));

      if (paths.size === 1) {
        agentPaths.set(id, [...paths][0]);
      }
    }

    for (const path of resource.headers.keys()) {
      if (!seen.has(path)) {
        resource.headers.delete(path);
      }
    }

    const allowed = new Set([activeId]);
    // Follow only explicit descendant edges; no unrelated session access.
    let changed = true;

    while (changed) {
      changed = false;

      for (const [child, parent] of parents) {
        if (allowed.has(parent) && !allowed.has(child)) {
          allowed.add(child);
          changed = true;
        }
      }
    }

    return { files, allowed, metadata, labels, agentPaths };
  }

  return {
    async read(kind, args, activeId) {
      if (!activeId || !uuid.test(activeId)) {
        return { available: false };
      }

      return cache.use(async (resource) => {
        const { files, allowed, metadata, labels, agentPaths } = await catalog(activeId, resource);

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
