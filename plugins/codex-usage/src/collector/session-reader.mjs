import { createSessionParser } from "./session-parser.mjs";
import { realpath, open } from "node:fs/promises";
import { constants } from "node:fs";
import { relative, isAbsolute, sep } from "node:path";
import { createInterface } from "node:readline";
import * as zlib from "node:zlib";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

const TAIL_BUFFER_BYTES = 65536;

const inside = (root, path) => {
  const rel = relative(root, path);

  return rel !== "" && rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel);
};

export async function readSession(file, createParser, onUsage, parseResponseUsage, checkpoint, onBytes = () => {}) {
  const parser = createSessionParser(createParser, parseResponseUsage, checkpoint);
  const end = await readSessionLines(file, (line) => parser.accept(line), checkpoint, onBytes);
  const { metadata, context, selected, gaps } = parser.finish(end);

  for (const event of selected) {
    await onUsage(event);
  }

  return { metadata, gaps, events: selected.length, context };
}

// Shared safe reader; consumers own parsing and publish only after success.
export async function readSessionLines(
  file,
  onLine,
  checkpoint,
  onBytes = () => {},
  { firstLineOnly = false, maxDecodedBytes = Infinity } = {}
) {
  const { root, path } = file;

  if (!inside(root, path) || (await realpath(path)) !== path) {
    throw new Error("Unsafe session file");
  }

  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  const resources = {};

  try {
    const range = await sessionRange(handle, path, checkpoint);
    const { start } = range;
    let { end } = range;

    if (!path.endsWith(".zst")) {
      if (firstLineOnly) {
        return await readFirstLine(handle, end, maxDecodedBytes, onBytes, onLine);
      }

      end = await findCompleteRecordBoundary(handle, start, end, onBytes);
    }

    prepareLineReader(handle, path, start, end, onBytes, maxDecodedBytes, resources);

    await consumeLines(resources.reader, onLine, firstLineOnly, resources.completion);

    return end;
  } finally {
    resources.reader?.close();
    resources.bounded?.destroy();
    resources.decoded?.destroy();
    resources.stream?.destroy();

    if (resources.completion) {
      await resources.completion;
    }

    await handle.close();
  }
}

function prepareLineReader(handle, path, start, end, onBytes, maxDecodedBytes, resources) {
  resources.stream = end > start ? handle.createReadStream({ autoClose: false, start, end: end - 1 }) : null;

  if (resources.stream) {
    resources.stream.on("data", (chunk) => onBytes(chunk.length));
  }

  if (resources.stream && path.endsWith(".zst")) {
    if (typeof zlib.createZstdDecompress !== "function") {
      throw new Error("Zstandard unavailable");
    }

    resources.decoded = zlib.createZstdDecompress();
    // Attach rejection handler immediately; await before emitting any usage.
    resources.completion = pipeline(resources.stream, resources.decoded).then(
      () => null,
      (error) => error
    );
  }

  if (resources.stream) {
    let input = resources.decoded ?? resources.stream;

    if (Number.isFinite(maxDecodedBytes)) {
      resources.bounded = decodedByteLimiter(maxDecodedBytes);
      const upstream = resources.completion;

      resources.completion = pipeline(input, resources.bounded).then(
        async () => (upstream ? await upstream : null),
        (error) => error
      );
      input = resources.bounded;
    }

    resources.reader = createInterface({ input, crlfDelay: Infinity });
  }
}

async function sessionRange(handle, path, checkpoint) {
  const stat = await handle.stat();

  if (!stat.isFile()) {
    throw new Error("Not a regular session file");
  }

  const incremental = checkpoint !== undefined;
  const start = checkpoint?.offset ?? 0;
  const end = stat.size;

  if (incremental && (path.endsWith(".zst") || start > end)) {
    throw new Error("Invalid checkpoint");
  }

  return { start, end };
}

async function consumeLines(reader, onLine, firstLineOnly, completion) {
  for await (const line of reader ?? []) {
    await onLine(line);

    if (firstLineOnly) {
      break;
    }
  }

  if (completion && !firstLineOnly) {
    const error = await completion;

    if (error) {
      throw error;
    }
  }
}

async function findCompleteRecordBoundary(handle, start, end, onBytes) {
  // Only commit complete newline-terminated records; never retain raw tails.
  const buf = Buffer.alloc(TAIL_BUFFER_BYTES);
  let found = false;

  while (end > start && !found) {
    const pos = Math.max(start, end - buf.length);
    const { bytesRead } = await handle.read(buf, 0, end - pos, pos);

    onBytes(bytesRead);

    if (bytesRead !== end - pos) {
      throw new Error("File changed during scan");
    }

    const i = buf.subarray(0, bytesRead).lastIndexOf(10);

    if (i >= 0) {
      end = pos + i + 1;
      found = true;
    } else {
      end = pos;
    }
  }

  return end;
}

async function readFirstLine(handle, end, maxDecodedBytes, onBytes, onLine) {
  const limit = Math.min(end, maxDecodedBytes);
  const buffer = Buffer.alloc(Math.min(TAIL_BUFFER_BYTES, limit));
  const chunks = [];
  let position = 0;

  while (position < limit) {
    const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, limit - position), position);

    onBytes(bytesRead);

    if (!bytesRead) {
      break;
    }

    const newline = buffer.subarray(0, bytesRead).indexOf(10);

    chunks.push(Buffer.from(buffer.subarray(0, newline < 0 ? bytesRead : newline)));
    position += bytesRead;

    if (newline >= 0) {
      await onLine(Buffer.concat(chunks).toString("utf8").replace(/\r$/, ""));

      return position - bytesRead + newline + 1;
    }
  }

  if (end > limit) {
    throw new Error("Execution read limit exceeded");
  }

  return 0;
}

function decodedByteLimiter(maxDecodedBytes) {
  let bytes = 0;

  return new Transform({
    transform(chunk, encoding, callback) {
      bytes += chunk.length;
      callback(bytes > maxDecodedBytes ? new Error("Execution read limit exceeded") : null, chunk);
    }
  });
}
