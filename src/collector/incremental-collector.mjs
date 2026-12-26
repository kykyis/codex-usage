import { createHash } from "node:crypto";
import { lstat, realpath, open } from "node:fs/promises";
import { constants } from "node:fs";
import { readSession } from "./session-reader.mjs";
import { collectUsage } from "./usage-pipeline.mjs";
import { createTokenParser, parseResponseUsage } from "../../dist/src/core/token-parser.js";

const SIGNATURE_SAMPLE_BYTES = 4096;
const MAX_READ_ATTEMPTS = 2;

const fileIdentity = (stat) => [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(":");

// Cache is process-local, scoped to one home, and replaced on every discovery.
export function createIncrementalCollector(home, { read = readSession } = {}) {
  let cache = new Map();
  let pending;
  let lastScan = null;
  const metrics = { hits: 0, fullReads: 0, appendReads: 0, bytesRead: 0, scans: 0 };

  function diagnostics() {
    return {
      totals: { ...metrics },
      lastScan: lastScan && { ...lastScan },
      cachedFiles: cache.size,
      cachedEvents: [...cache.values()].reduce((n, entry) => n + entry.result.events.length, 0),
      heapUsedBytes: process.memoryUsage().heapUsed
    };
  }

  async function scan() {
    const started = performance.now();
    const before = { ...metrics };
    const next = new Map();
    const snapshot = await collectUsage(home, (file) =>
      readStableSession(file, next, cache.get(file.path), read, metrics)
    );

    cache = next;
    metrics.scans++;
    lastScan = {
      durationMs: Math.round((performance.now() - started) * 100) / 100,
      ...Object.fromEntries(Object.keys(metrics).map((key) => [key, metrics[key] - before[key]]))
    };

    return snapshot;
  }

  return {
    metrics,
    diagnostics,
    async fullReload() {
      if (pending) {
        await pending;
      }

      cache.clear();

      return this.collect();
    },
    collect() {
      if (!pending) {
        pending = scan().finally(() => {
          pending = undefined;
        });
      }

      return pending;
    }
  };
}

async function readBoundarySignature(file, offset, metrics) {
  if ((await realpath(file.path)) !== file.path) {
    throw new Error("Unsafe session file");
  }

  const handle = await open(file.path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);

  try {
    const stat = await handle.stat();

    if (!stat.isFile() || stat.size < offset) {
      throw new Error("Changed session file");
    }

    const size = Math.min(SIGNATURE_SAMPLE_BYTES, offset);
    const first = Buffer.alloc(size);
    const last = Buffer.alloc(size);
    const a = await handle.read(first, 0, size, 0);
    const b = await handle.read(last, 0, size, offset - size);

    metrics.bytesRead += a.bytesRead + b.bytesRead;

    if (a.bytesRead !== size || b.bytesRead !== size) {
      throw new Error("Changed session file");
    }

    // Hash only boundary samples, never retain conversation bytes.
    return createHash("sha256").update(first).update(last).digest("hex");
  } finally {
    await handle.close();
  }
}

async function readUsageEvents(file, checkpoint, read, metrics) {
  const events = [];

  return {
    ...(await read(
      file,
      createTokenParser,
      (event) => events.push(event),
      parseResponseUsage,
      checkpoint,
      (bytes) => {
        metrics.bytesRead += bytes;
      }
    )),
    events
  };
}

function canAppend(previous, stat) {
  return previous?.checkpoint && stat.dev === previous.dev && stat.ino === previous.ino && stat.size > previous.size;
}

async function readStableSession(file, next, previous, read, metrics) {
  for (let attempt = 0; attempt < MAX_READ_ATTEMPTS; attempt++) {
    const stat = await lstat(file.path);

    await validateSessionFile(file, stat);

    const key = fileIdentity(stat);

    if (attempt === 0 && previous?.key === key) {
      metrics.hits++;
      next.set(file.path, previous);

      return previous.result;
    }

    const plain = !file.path.endsWith(".zst");
    let checkpoint = plain ? {} : undefined;

    try {
      if (
        attempt === 0 &&
        plain &&
        canAppend(previous, stat) &&
        (await readBoundarySignature(file, previous.checkpoint.offset, metrics)) === previous.signature
      ) {
        checkpoint = previous.checkpoint;
        metrics.appendReads++;
      } else {
        metrics.fullReads++;
      }

      const result = await readUsageEvents(file, checkpoint, read, metrics);

      const signature = checkpoint ? await readBoundarySignature(file, checkpoint.offset, metrics) : undefined;
      const after = await lstat(file.path);

      if (fileIdentity(after) !== key) {
        throw new Error("Session changed during scan");
      }

      next.set(file.path, {
        key,
        dev: stat.dev,
        ino: stat.ino,
        size: stat.size,
        checkpoint,
        signature,
        result
      });

      return result;
    } catch (error) {
      if (attempt === MAX_READ_ATTEMPTS - 1) {
        throw error;
      }
    }
  }

  throw new Error("Unstable session file");
}

async function validateSessionFile(file, stat) {
  if (!stat.isFile() || (await realpath(file.path)) !== file.path) {
    throw new Error("Unsafe session file");
  }
}
