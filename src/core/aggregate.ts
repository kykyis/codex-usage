import { cacheHitRatio, type TokenBreakdown } from "./token-metrics.js";

export interface UsageEvent {
  readonly sessionId: string;
  readonly timestamp: number;
  readonly tokens: TokenBreakdown;
  readonly role?: string;
  readonly model?: string;
}
type Counts = { -readonly [K in keyof TokenBreakdown]: number };
const zero = (): Counts => ({ input: 0, cached: 0, output: 0, reasoning: 0, total: 0 });

function add(target: Counts, source: TokenBreakdown): void {
  for (const key of ["input", "cached", "output", "reasoning", "total"] as const) {
    const n = source[key];

    if (!Number.isSafeInteger(n) || n < 0 || !Number.isSafeInteger(target[key] + n)) {
      throw new RangeError("Invalid token count");
    }

    target[key] += n;
  }

  if (source.input + source.cached + source.output + source.reasoning !== source.total) {
    throw new RangeError("Inconsistent total");
  }
}
function group(map: Map<string, Counts>, name: string | undefined, tokens: TokenBreakdown) {
  const key = name?.trim() || "Unknown";
  const counts = map.get(key) ?? zero();

  add(counts, tokens);
  map.set(key, counts);
}
function addBucket(map: Map<string, number>, name: string | undefined, total: number) {
  const key = name?.trim() || "Unknown";

  map.set(key, (map.get(key) ?? 0) + total);
}

function validateInterval(start: number, end: number, bucketCount: number): void {
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    end <= start ||
    !Number.isInteger(bucketCount) ||
    bucketCount < 1 ||
    bucketCount > 120
  ) {
    throw new RangeError("Invalid aggregation interval");
  }
}

export function aggregateUsage(
  events: Iterable<UsageEvent>,
  ids: ReadonlySet<string>,
  start: number,
  end: number,
  bucketCount = 24,
  bucketWidth?: number
) {
  validateInterval(start, end, bucketCount);

  const total = zero();
  const width = bucketWidth ?? (end - start) / bucketCount;

  if (!Number.isFinite(width) || width <= 0) {
    throw new RangeError("Invalid bucket width");
  }

  const first = Math.floor(start / width);
  const count = Math.ceil(end / width) - first;
  const buckets = Array.from({ length: count }, (_, i) => ({
    start: (first + i) * width,
    end: (first + i + 1) * width,
    tokens: zero(),
    agents: new Map<string, number>(),
    models: new Map<string, number>()
  }));
  const roles = new Map<string, Counts>();
  const models = new Map<string, Counts>();

  for (const event of events) {
    if (!ids.has(event.sessionId)) {
      continue;
    }

    if (!Number.isFinite(event.timestamp)) {
      throw new RangeError("Invalid event timestamp");
    }

    if (event.timestamp < start || event.timestamp >= end) {
      continue;
    }

    const index = Math.min(count - 1, Math.floor(event.timestamp / width) - first);
    const bucket = buckets[index];

    if (!bucket) {
      throw new RangeError("Invalid bucket");
    }

    add(total, event.tokens);
    add(bucket.tokens, event.tokens);
    addBucket(bucket.agents, event.role, event.tokens.total);
    addBucket(bucket.models, event.model, event.tokens.total);
    group(roles, event.role, event.tokens);
    group(models, event.model, event.tokens);
  }

  const breakdown = (map: Map<string, Counts>) =>
    [...map]
      .map(([name, tokens]) => ({ name, tokens, share: total.total === 0 ? null : (100 * tokens.total) / total.total }))
      .sort((a, b) => b.tokens.total - a.tokens.total || a.name.localeCompare(b.name));

  return {
    total,
    cacheHitRatio: cacheHitRatio(total),
    buckets: buckets.map((b) => ({ ...b, agents: [...b.agents], models: [...b.models] })),
    agents: breakdown(roles),
    models: breakdown(models)
  };
}
