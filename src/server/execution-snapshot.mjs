import { constants } from "node:fs";
import { stat, open, realpath } from "node:fs/promises";
import { randomUUID, createHash } from "node:crypto";
import { fileSignature, exceedsExecutionReadLimit } from "./execution-catalog.mjs";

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

async function canReusePrefix(snapshot, id, identity, file, info) {
  return (
    snapshot?.id === id &&
    snapshot.identity === identity &&
    !file.path.endsWith(".zst") &&
    info.size > snapshot.size &&
    snapshot.fingerprint &&
    snapshot.fingerprint === (await fingerprint(file, snapshot.offset))
  );
}

export async function loadExecutionSnapshot(source, id, resource, read) {
  const { file, reconciled, reconciledSignature } = source;
  const info = await stat(file.path);
  const signature = fileSignature(file, info);

  if (reconciled && reconciledSignature !== signature) {
    return { available: false, reason: "Session changed during read" };
  }

  let snapshot = resource.snapshot;

  if (!snapshot || snapshot.id !== id || snapshot.signature !== signature) {
    const identity = JSON.stringify([file.path, info.dev, info.ino]);
    const append = await canReusePrefix(snapshot, id, identity, file, info);

    // Avoid retaining arbitrarily large selected histories in the panel process.
    if (exceedsExecutionReadLimit(file, info)) {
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

    if (fileSignature(file, after) !== signature) {
      return { available: false, reason: "Session changed during read" };
    }

    const stablePrefix =
      preservesSnapshotPrefix(append, reconciled, snapshot, result);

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

  return { available: true, snapshot };
}

function preservesSnapshotPrefix(append, reconciled, snapshot, result) {
  return (
    append &&
      !reconciled &&
      snapshot.events.length <= result.events.length &&
      snapshot.events.every((event, i) => event === result.events[i])
  );
}
