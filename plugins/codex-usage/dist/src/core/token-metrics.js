function safeCount(value) {
    return Number.isSafeInteger(value) && value >= 0;
}
/** Throws on malformed or semantically inconsistent provider counters. */
export function splitTokenUsage(usage) {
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
export function cacheHitRatio(usage) {
    const totalInput = usage.input + usage.cached;
    return totalInput === 0 ? null : (100 * usage.cached) / totalInput;
}
//# sourceMappingURL=token-metrics.js.map