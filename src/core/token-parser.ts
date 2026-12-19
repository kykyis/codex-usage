import { splitTokenUsage, type RawTokenUsage, type TokenBreakdown } from "./token-metrics.js";

type Obj = Record<string, unknown>;
function obj(v: unknown): Obj | undefined {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : undefined;
}
function count(v: unknown): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
}
function counters(v: unknown): RawTokenUsage | undefined {
  const o = obj(v);

  if (!o) {
    return;
  }

  const { input_tokens, cached_input_tokens, output_tokens, reasoning_output_tokens } = o;

  if (!count(input_tokens) || !count(cached_input_tokens) || !count(output_tokens) || !count(reasoning_output_tokens)) {
    return;
  }

  const raw = {
    inputTokens: input_tokens,
    cachedInputTokens: cached_input_tokens,
    outputTokens: output_tokens,
    reasoningOutputTokens: reasoning_output_tokens
  };

  try {
    const split = splitTokenUsage(raw);

    if (o.total_tokens !== undefined && o.total_tokens !== split.total) {
      return;
    }

    return raw;
  } catch {
    return;
  }
}
const zero: RawTokenUsage = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, reasoningOutputTokens: 0 };

function difference(a: RawTokenUsage, b: RawTokenUsage): RawTokenUsage {
  return {
    inputTokens: a.inputTokens - b.inputTokens,
    cachedInputTokens: a.cachedInputTokens - b.cachedInputTokens,
    outputTokens: a.outputTokens - b.outputTokens,
    reasoningOutputTokens: a.reasoningOutputTokens - b.reasoningOutputTokens
  };
}
export type ParseResult =
  | { kind: "ignored" | "invalid" | "duplicate" | "discontinuity" }
  | { kind: "usage"; timestamp: number; tokens: TokenBreakdown };

/**
 * One instance per complete session stream, read from its beginning.
 * Only cumulative event_msg/token_count is authoritative in this provisional
 * adapter. Other usage record types and last_token_usage are never added.
 * A discontinuity requires a fresh baseline; missing intervals are not guessed.
 */
export function createTokenParser() {
  let previous: RawTokenUsage | undefined = zero;
  let previousTime = -Infinity;

  return function parse(line: string): ParseResult {
    let record: Obj | undefined;

    try {
      record = obj(JSON.parse(line));
    } catch {
      return { kind: "invalid" };
    }

    if (!record) {
      return { kind: "invalid" };
    }

    const payload = obj(record.payload);

    if (record.type !== "event_msg" || payload?.type !== "token_count") {
      return { kind: "ignored" };
    }

    if (payload.info === null) {
      return { kind: "ignored" };
    }

    const current = counters(obj(payload.info)?.total_token_usage);
    const timestamp = typeof record.timestamp === "string" ? Date.parse(record.timestamp) : NaN;

    if (!current || !Number.isFinite(timestamp)) {
      previous = undefined;

      return { kind: "invalid" };
    }

    if (timestamp < previousTime) {
      previous = undefined;

      return { kind: "discontinuity" };
    }

    previousTime = timestamp;

    if (!previous) {
      previous = current;

      return { kind: "discontinuity" };
    }

    const delta = difference(current, previous);

    previous = current;

    try {
      const tokens = splitTokenUsage(delta);

      return tokens.total === 0 ? { kind: "duplicate" } : { kind: "usage", timestamp, tokens };
    } catch {
      return { kind: "discontinuity" };
    }
  };
}

/** Parse a single response, never a turn or thread accumulator. */
export function parseResponseUsage(record: unknown): ParseResult {
  const o = obj(record);

  if (o?.type !== "token_usage_record") {
    return { kind: "ignored" };
  }

  const raw = counters(obj(o.payload)?.usage);
  const timestamp = typeof o.timestamp === "string" ? Date.parse(o.timestamp) : NaN;

  if (!raw || !Number.isFinite(timestamp)) {
    return { kind: "invalid" };
  }

  return { kind: "usage", timestamp, tokens: splitTokenUsage(raw) };
}
