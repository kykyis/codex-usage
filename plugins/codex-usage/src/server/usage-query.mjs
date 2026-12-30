import { scopes, periods as periodConfig } from "../shared/usage-config.mjs";
import { createSessionIndex } from "../../dist/src/core/session-index.js";
import { aggregateUsage } from "../../dist/src/core/aggregate.js";

const periods = new Map(periodConfig.map((p) => [p.label, p.duration]));

export function queryUsage(snapshot, { scope, period, activeId }, now = Date.now()) {
  validateQuery(scope, period, activeId, now);

  const index = createSessionIndex(snapshot.sessions, snapshot.edges);
  const selection = index.select(scope, activeId);
  const coverage = snapshot.coverage;

  if (!selection.available || (coverage.discoveryFailed && snapshot.sessions.length === 0)) {
    return { available: false, coverage };
  }

  const { start, bucketCount, width } = usageWindow(snapshot, selection, period, now);
  const stats = aggregateUsage(snapshot.events, selection.ids, start, now, bucketCount, width);

  return {
    available: true,
    coverage,
    ...stats,
    context: scope === "Session" ? (snapshot.contexts?.get(activeId) ?? null) : null,
    updatedAt: now
  };
}

function validateQuery(scope, period, activeId, now) {
  if (
    !scopes.includes(scope) ||
    !periods.has(period) ||
    !Number.isSafeInteger(now) ||
    now < 1 ||
    (scope !== "Global" && (typeof activeId !== "string" || !activeId))
  ) {
    throw new RangeError("Invalid usage query");
  }
}

function usageWindow(snapshot, selection, period, now) {
  const duration = periods.get(period);
  let start = duration === null ? now - 1 : now - duration;

  if (duration === null) {
    for (const event of snapshot.events) {
      if (selection.ids.has(event.sessionId) && event.timestamp < start) {
        start = event.timestamp;
      }
    }
  }

  const bucketCount = periodConfig.find((p) => p.label === period).buckets;
  // All-time resolution changes only when the history crosses a power-of-two threshold.
  const width =
    duration === null
      ? 60000 * 2 ** Math.max(0, Math.ceil(Math.log2((now - start) / bucketCount / 60000)))
      : duration / bucketCount;

  return { start, bucketCount, width };
}
