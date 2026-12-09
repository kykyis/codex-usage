/** Non-overlapping usage categories. All values are integral token counts. */
export interface RawTokenUsage {
  readonly inputTokens: number;
  readonly cachedInputTokens: number;
  readonly outputTokens: number;
  readonly reasoningOutputTokens: number;
}

export interface TokenBreakdown {
  readonly input: number;
  readonly cached: number;
  readonly output: number;
  readonly reasoning: number;
  readonly total: number;
}

function safeCount(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

/** Throws on malformed or semantically inconsistent provider counters. */
export function splitTokenUsage(usage: RawTokenUsage): TokenBreakdown {
  const values = Object.values(usage);
  if (!values.every(safeCount)) {
    throw new RangeError("Token counters must be non-negative safe integers");
  }
  if (usage.cachedInputTokens > usage.inputTokens) {
    throw new RangeError("Cached input exceeds total input");
  }
  if (usage.reasoningOutputTokens > usage.outputTokens) {
    throw new RangeError("Reasoning output exceeds total output");
  }

  const input = usage.inputTokens - usage.cachedInputTokens;
  const cached = usage.cachedInputTokens;
  const output = usage.outputTokens - usage.reasoningOutputTokens;
  const reasoning = usage.reasoningOutputTokens;
  const total = usage.inputTokens + usage.outputTokens;

  if (!Number.isSafeInteger(total)) {
    throw new RangeError("Total token count exceeds safe integer precision");
  }
  return { input, cached, output, reasoning, total };
}

/** Returns null when no input was consumed. */
export function cacheHitRatio(usage: Pick<TokenBreakdown, "input" | "cached">): number | null {
  const totalInput = usage.input + usage.cached;
  return totalInput === 0 ? null : (100 * usage.cached) / totalInput;
}

export function formatTokens(value: number): string {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError("Expected finite non-negative token count");
  }
  if (value >= 1_000_000_000) return (value / 1_000_000_000).toFixed(2) + "B";
  if (value >= 1_000_000) return (value / 1_000_000).toFixed(2) + "M";
  if (value >= 1_000) return (value / 1_000).toFixed(1) + "K";
  return String(Math.round(value));
}
