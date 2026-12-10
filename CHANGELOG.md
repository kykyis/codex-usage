# 1.1.0 (unreleased)

- Tag-driven reproducible packaging and publication gates.
- Complete-line parsing parity, bounded retry and cache invalidation tests.
- Visibility-aware polling, timeout recovery and idle collector eviction.
- Distinct dashboard states and stale filter response protection.
- Compact token counts through trillions (K/M/B/T).

# 1.0.1

- Replace CLI catalog subprocess with local models_cache.json; support major-only versions and same-class visible successors without upgrade metadata.
- Add catalog debug status and real-catalog regression tests.

# 1.0.0

- Model awareness: explicit same-class catalog upgrades in Session periods up to seven days; fail closed on unavailable catalog.
- Incremental collector manually validated on 88 rollouts, 3575 events, 52 scans. Full reload 730.70–839.74 ms; unchanged scans 9.18–22.39 ms; append 17.96–23.69 ms. Three forced reloads; 352 full reads total. Short heap observation only; no end-to-end benchmark.


## 0.8.1
- Recursive agent graph with SQLite fallback.
- Conservative response attribution and duplicate reconciliation.
- Paginated inherited history exclusion and session context snapshot.
- Coverage remains partial; legacy inherited history is not verified.

## 0.8.2 — compressed rollouts

Both sessions and archived_sessions accept rollout-*.jsonl and rollout-*.jsonl.zst. Native Node Zstandard streaming (Node >=22.15.0) requires no external process, temporary files or additional dependency. Failed decompression excludes the entire file and increments readFailures. Existing thread reconciliation deduplicates copies across formats. Physically deleted history is intentionally not retained. Coverage remains partial.

## 0.8.3 — Agent fallback

Confirmed subagents without an explicit role are classified as `Subagent (unspecified)` after metadata reconciliation and parent-edge recovery. Unknown remains reserved for insufficient evidence. Model and token accounting are unchanged.

## 0.8.5 — Runtime version

The footer, MCP server and app initialization use the package.json version read once at startup relative to the installed module. Release packaging must derive plugin manifest version from the same package metadata.

## 0.9.0 — Incremental collection

Process-local cache of normalized usage; unchanged files are reused, growing plain rollouts resume from complete newline boundaries, changed compressed files are reread, and deleted files are evicted. Append detection assumes append-only rollout writers and checks inode and hashed boundary samples; arbitrary middle rewrites combined with growth are not guaranteed detectable. Refresh options: 5s, 30s, 1m, 5m, 15m, Sleep. Preferences use UI localStorage when available. No raw conversation cache.
