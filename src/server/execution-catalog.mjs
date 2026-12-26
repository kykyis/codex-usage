import { basename } from "node:path";
import { readSessionLines } from "../collector/session-reader.mjs";
import { extractSessionMetadata } from "../collector/session-metadata.mjs";
import { stat } from "node:fs/promises";

export const fileSignature = (file, info) =>
  JSON.stringify([file.path, info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs]);

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const nonemptyLabel = (value) => (typeof value === "string" && value.trim() ? value.trim() : undefined);

function agentLabel(header, meta) {
  const sub = header?.source?.subagent;
  const spawn = sub?.thread_spawn;

  if (sub?.other === "guardian") {
    return "Guardian";
  }

  const path = nonemptyLabel(header?.agent_path) ?? nonemptyLabel(spawn?.agent_path);
  const label = agentPathLabel(path);

  return (
    label ?? nonemptyLabel(header?.agent_nickname) ?? nonemptyLabel(spawn?.agent_nickname) ?? nonemptyLabel(meta?.role)
  );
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

async function readCatalogHeader(file, resource) {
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
      agentPath: nonemptyLabel(header?.agent_path) ?? nonemptyLabel(header?.source?.subagent?.thread_spawn?.agent_path)
    };

    if (fileSignature(file, await stat(file.path)) !== key) {
      return undefined;
    }

    if (meta) {
      resource.headers.set(file.path, entry);
    }
  }

  return entry;
}

export async function catalog(activeId, resource, { home, discover, state }) {
  const metadata = await state(home);
  const files = await discoverCatalogFiles(home, discover);

  const parents = new Map(metadata.parents);
  const labels = new Map();
  const agentPaths = new Map();
  const seen = new Set();

  for (const [id, candidates] of files) {
    const evidence = [];

    for (const file of candidates) {
      seen.add(file.path);

      try {
        const entry = await readCatalogHeader(file, resource);

        if (entry?.meta?.id === id) {
          evidence.push(entry);
        }
      } catch {
        /* unreadable header is not ancestry evidence */
      }
    }

    applyCatalogEvidence(id, evidence, parents, labels, agentPaths);
  }

  for (const path of resource.headers.keys()) {
    if (!seen.has(path)) {
      resource.headers.delete(path);
    }
  }

  const allowed = allowedDescendants(activeId, parents);

  return { files, allowed, metadata, labels, agentPaths };
}

async function discoverCatalogFiles(home, discover) {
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

  return files;
}

function applyCatalogEvidence(id, evidence, parents, labels, agentPaths) {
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

function allowedDescendants(activeId, parents) {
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

  return allowed;
}

export function exceedsExecutionReadLimit(file, info) {
  const limit = file.path.endsWith(".zst") ? 16 * 1024 * 1024 : 128 * 1024 * 1024;

  return info.size > limit;
}

function agentPathLabel(path) {
  const leaf = path?.split("/").filter(Boolean).at(-1);

  return leaf && leaf !== "root" ? leaf[0].toUpperCase() + leaf.slice(1) : undefined;
}
