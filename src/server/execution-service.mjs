import { projectTurns } from "../collector/execution-turn-projection.mjs";
import { classifyTool, isAgentOperation } from "../shared/tool-catalog.mjs";
import { unmatchedTerminalSessions } from "../collector/execution-terminal-sessions.mjs";
import { processNavigation } from "../collector/execution-process-references.mjs";
import { groupExecution } from "../collector/execution-grouping.mjs";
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

const hasArguments = (value) => value != null && (typeof value !== "string" || value.length > 0);

function childKinds(events) {
  return [
    ...new Set(
      events.flatMap((child) =>
        child.kind === "call" && isAgentOperation(child) ? ["call", "agent_operation"] : [child.kind]
      )
    )
  ];
}

function referenceCount(events, navigation) {
  const edges = new Set();

  for (const event of events) {
    const links = navigation.get(event.id);

    for (const ref of links?.processReferences ?? []) {
      edges.add(JSON.stringify([event.id, ref.eventId]));
    }

    for (const ref of links?.processBackReferences ?? []) {
      edges.add(JSON.stringify([ref.eventId, event.id]));
    }
  }

  return edges.size;
}

function executionProjection(snapshot, grouped) {
  if (!grouped) {
    return (snapshot.timeline ??= {
      roots: snapshot.events,
      children: new Map(),
      relations: new Map(),
      groups: new Map(),
      grouped: false
    });
  }

  if (snapshot.grouped) {
    return snapshot.grouped;
  }

  const { groups, relations } = groupExecution(snapshot.events);
  const children = new Map(),
    roots = [];

  for (const event of snapshot.events) {
    const parent = relations.get(event.id)?.parentId;

    if (!parent) {
      roots.push(event);
      continue;
    }

    if (!children.has(parent)) {
      children.set(parent, []);
    }

    children.get(parent).push(event);
  }

  const byId = new Map(snapshot.events.map((event) => [event.id, event]));
  const containers = new Map(
    groups.map((group) => {
      const members = children.get(group.id) ?? [];

      return [
        group.id,
        {
          cellId: group.cellId,
          state: group.state,
          childCount: members.length,
          childKinds: childKinds(members),
          referenceCount: referenceCount([byId.get(group.id), ...members].filter(Boolean), snapshot.processNavigation)
        }
      ];
    })
  );

  return (snapshot.grouped = { roots, children, relations, groups: containers, grouped: true });
}

function turnProjection(snapshot) {
  if (snapshot.byTurn) {
    return snapshot.byTurn;
  }

  const grouped = executionProjection(snapshot, true);
  const projected = projectTurns(snapshot.events, snapshot.turnBoundaries ?? [], grouped.relations);
  const groups = new Map(),
    relations = new Map();
  const byId = new Map(snapshot.events.map((event) => [event.id, event]));

  for (const [id, parentId] of projected.parents) {
    relations.set(id, { ...grouped.relations.get(id), parentId });
  }

  for (const [id, cellReference] of projected.cellReferences) {
    relations.set(id, { ...relations.get(id), cellReference });
  }

  for (const [id, group] of grouped.groups) {
    const members = projected.children.get(id) ?? [];

    groups.set(id, {
      ...group,
      childCount: members.length,
      childKinds: childKinds(members),
      referenceCount: referenceCount([byId.get(id), ...members].filter(Boolean), snapshot.processNavigation)
    });
  }

  for (const [id] of projected.turns) {
    const members = projected.children.get(id) ?? [];

    groups.set(id, {
      childCount: members.length,
      childKinds: childKinds(members.flatMap((event) => [event, ...(projected.children.get(event.id) ?? [])]))
    });
  }

  return (snapshot.byTurn = {
    roots: projected.roots,
    children: projected.children,
    relations,
    groups,
    grouped: true,
    byTurn: true
  });
}

function eventSummary(record, projection, navigation) {
  const { output, arguments: details, ...event } = record;
  const group = projection.groups.get(event.id);

  return {
    ...event,
    hasArguments: hasArguments(details),
    ...navigation.get(event.id),
    ...projection.relations.get(event.id),
    ...(group ? { group } : {})
  };
}

function projectionPage(projection, args, navigation) {
  const parent = projection.grouped ? args.parentId : undefined;

  if (parent && !projection.groups.has(parent)) {
    return { available: false };
  }

  let targetParent = args.targetId ? projection.relations.get(args.targetId)?.parentId : undefined;
  const source = parent ? (projection.children.get(parent) ?? []) : projection.roots;
  let target = args.targetId ? (parent ? args.targetId : (targetParent ?? args.targetId)) : undefined;

  if (projection.byTurn && args.targetId) {
    target = args.targetId;

    while (projection.relations.get(target)?.parentId && projection.relations.get(target).parentId !== parent) {
      target = projection.relations.get(target).parentId;
    }

    targetParent = target === args.targetId ? undefined : target;
  }

  const targetIndex = target ? source.findIndex((event) => event.id === target) : -1;

  if (args.targetId && targetIndex < 0) {
    return { available: false, reason: "Target unavailable" };
  }

  const end = Math.min(args.targetId ? targetIndex + 1 : (args.before ?? source.length), source.length);
  const start = Math.max(0, end - (args.limit ?? 100));

  return {
    available: true,
    events: source.slice(start, end).map((event) => eventSummary(event, projection, navigation)),
    nextBefore: start || null,
    total: source.length,
    ...(projection.grouped && args.targetId ? { targetParent } : {})
  };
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
          const event = snapshot.events.find((e) => e.id === args.eventId);

          if (!event) {
            return { available: false };
          }

          snapshot.processNavigation ??= processNavigation(snapshot.events);
          const references = snapshot.processNavigation.get(event.id)?.processReferences;
          const output = event.output;
          const argumentText =
            typeof event.arguments === "string"
              ? event.arguments
              : event.arguments == null
                ? ""
                : JSON.stringify(event.arguments, null, 2);
          const text = argumentText + (argumentText && output != null ? "\n\n" : "") + (output ?? "");
          const start = args.offset ?? 0;
          const limit = 16000;
          let end = Math.min(start + limit, text.length);

          if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) {
            end--;
          }

          if (start > text.length) {
            return { available: false };
          }

          return {
            available: true,
            generation: snapshot.generation,
            event: {
              id: event.id,
              ...(references ? { processReferences: references } : {}),
              ...(event.kind === "agent"
                ? { agentThreadId: event.arguments?.agentThreadId, agentPath: event.arguments?.agentPath }
                : {}),
              ...(["agent_operation", "call"].includes(event.kind)
                ? {
                    agentTargets: [
                      ...new Set(
                        event.kind === "agent_operation"
                          ? (event.arguments?.receiverThreadIds ?? [])
                          : isAgentOperation(event) &&
                              ["followup_task", "send_message"].includes(classifyTool(event).identity)
                            ? [event.arguments?.target]
                            : []
                      )
                    ]
                      .map((target) =>
                        event.kind === "agent_operation"
                          ? allowed.has(target) && files.has(target)
                            ? target
                            : null
                          : resolveAgentTarget(target, allowed, files, agentPaths)
                      )
                      .filter(Boolean)
                  }
                : {}),
              text: text.slice(start, end),
              argumentLength: argumentText.length,
              outputStart: argumentText.length + (argumentText && output != null ? 2 : 0),
              argumentFormat: typeof event.arguments === "string" ? "text" : "json",
              hasOutput: output != null,
              stdoutLength: event.stdoutLength,
              stderrLength: event.stderrLength
            },
            nextOffset: end < text.length ? end : null
          };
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
