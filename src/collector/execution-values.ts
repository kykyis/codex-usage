import type { CellHeader } from "./execution-event.js";

export function recordValue(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

export function processId(value: unknown): string | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 0 ? String(value) : null;
  }

  return typeof value === "string" && /^(0|[1-9][0-9]*)$/.test(value) && value.length <= 32 ? value : null;
}

export function outputText(value: unknown): string | null {
  if (typeof value === "string") {
    return value;
  }

  if (Array.isArray(value)) {
    const texts: string[] = [];

    for (const raw of value as unknown[]) {
      const block = recordValue(raw);

      if (
        block &&
        (block.type === "text" || block.type === "input_text" || block.type === "output_text") &&
        typeof block.text === "string"
      ) {
        texts.push(block.text);
      }
    }

    return texts.length ? texts.join("") : null;
  }

  const record = recordValue(value);

  return Array.isArray(record?.content) ? outputText(record.content) : null;
}

export function characterCount(text: unknown): number | null {
  if (typeof text !== "string") {
    return null;
  }

  let count = 0;

  for (const _character of text) {
    count++;
  }

  return count;
}

function terminalHeader(line: string): CellHeader | null {
  const state = /^Script (completed|failed|terminated|cancelled|timed out)$/i.exec(line)?.[1]?.toLowerCase();

  switch (state) {
    case "completed":
    case "failed":
    case "terminated":
    case "cancelled":
    case "timed out":
      return { state, cellId: null };
    default:
      return null;
  }
}

export function cellHeader(value: unknown): CellHeader | null {
  if (typeof value === "string") {
    try {
      const decoded: unknown = JSON.parse(value);

      if (Array.isArray(decoded) || typeof decoded === "string") {
        value = decoded;
      }
    } catch {
      /* plain text */
    }
  }

  const first = Array.isArray(value) ? recordValue(value[0])?.text : value;

  if (typeof first !== "string") {
    return null;
  }

  const line = (first.split(/\r?\n/, 1)[0] ?? "").trim();
  const cellId = /^Script running with cell ID (\S+)$/.exec(line)?.[1];

  return cellId ? { state: "running", cellId } : terminalHeader(line);
}

/** Redact encrypted fields recursively before exposing arguments. */
export function safeArguments(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(safeArguments);
  }

  const record = recordValue(value);

  if (!record) {
    return value ?? null;
  }

  return Object.fromEntries(
    Object.entries(record).map(([key, item]) => [
      key,
      key === "encrypted_content" || key === "ciphertext" ? "[encrypted]" : safeArguments(item)
    ])
  );
}
