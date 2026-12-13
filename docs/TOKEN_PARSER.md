# Token parsing

The core parser (`src/core/token-parser.ts`) converts cumulative event_msg/token_count snapshots into deltas. One parser is initialized at zero per complete stream and retained in incremental checkpoints. Invalid counters, resets and out-of-order timestamps produce gaps; identical snapshots emit no usage. Counters must be non-negative safe integers, with cached input and reasoning bounded by their parent categories.

The collector session parser also accepts token_usage_record responses with matching thread ID and nonempty response ID. Duplicate response IDs are reconciled; conflicting IDs are excluded. Explicit response model takes precedence over matching turn metadata.

When cumulative records exist, their deltas and timestamps remain authoritative. A response supplies model attribution only when its four token categories match a delta uniquely in both directions and its timestamp is within the preceding five seconds. Ambiguous matches lose model attribution; unmatched responses count as gaps. Response-only streams use validated responses. The sources are never summed.

Records below subagent_history_start_ordinal are skipped when the boundary exists; missing ordinals then count as gaps. Legacy inherited history without a boundary remains a limitation. last_token_usage is used for context, not added to usage totals. See [collector](LOCAL_COLLECTOR.md).
