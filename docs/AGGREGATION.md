# Aggregation

`src/core/aggregate.ts` aggregates normalized events selected by session ID and timestamp in a half-open interval [start, end). Totals, chart buckets, agent and model breakdowns use the same event set. Buckets are equal-width; the core defaults to 24 and accepts 1–120. The server selects bucket counts and rolling durations from shared configuration. All time starts at the earliest selected event or now minus 1 ms.

Token categories are disjoint: input excludes cached input, output excludes reasoning. Total is raw input plus raw output. Cache hit percentage is cached / (input + cached) × 100, or null when the denominator is zero. Breakdown shares are null for zero total; missing labels become Unknown. Counts must be non-negative safe integers with consistent totals.

Zero totals describe recorded events, not complete history. Context is a separate session snapshot, not an aggregate.
