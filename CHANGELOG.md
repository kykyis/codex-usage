# Changelog

## 1.1.4 — final UI polish

- Center hover tooltips above the pointer with a 4px gap and viewport fallback.
- Hide hover tooltips on scroll/resize; reposition pinned tooltips and hide offscreen anchors until visible.
- Remove redundant chart legend; retain metric and tooltip colors.

## 1.1.3 — tooltip polish

- Preserve pinned chart slot across refresh; dismiss on outside click or Escape.
- Reduce pointer tooltip gap, space metric info icons and align header.

## 1.1.2 — desktop layout fixes

- Header/footer spacing, cursor-relative tooltips, chart click pinning and thin focus indicator.
- Chart legend dots precede labels. No accounting changes.

## 1.1.1 — published UI polish

- Improved header spacing, native select chevrons, consistent progress indicators and responsive layout.
- Custom token and chart tooltips; removed duplicate chart details.
- Display unspecified subagents as Subagent; no accounting changes.
- Desktop feedback identified spacing and tooltip positioning issues addressed in 1.1.2.

## 1.1.0 — published

- Visibility-aware polling, idle collector eviction, dashboard states and K/M/B/T formatting.
- Separate UI, MCP transport, application service, collector and shared contracts.
- Independent baseline regression, security and package gates; benchmarks through one million records.
- Published in release workflow 48655498478. User confirmed primary desktop functions; debug not manually checked.

Historical development notes retained from the previous README.

## 0.8.1 development: agent and response metadata

The collector optionally opens `$CODEX_HOME/state_5.sqlite` with Node's built-in SQLite driver in read-only mode. It queries only `threads(id, agent_role, cwd)` and `thread_spawn_edges(parent_thread_id, child_thread_id)`. SQLite may access its WAL and shared-memory sidecars; the plugin does not issue database writes. Missing database, unsupported runtime or incompatible schema falls back to JSONL. No nickname, conversation text, credentials or historical model inference from the current thread model is requested.

JSONL response records contribute model attribution using explicit response model or matching turn metadata. Response IDs are deduplicated within each stream. When cumulative deltas exist, response records replace matching deltas only (same token categories, ordered timestamps within five seconds); unmatched cumulative usage is retained. This is a conservative heuristic, not verified request identity. Response-only streams use validated response records. No summation of both sources. Context remains unavailable pending verification of its semantics. Tests and release acceptance are pending.

## 0.8.1
Agent graph uses JSONL and optional read-only state_5.sqlite metadata; response attribution and duplicate reconciliation preserve validated usage. Session context uses last_token_usage.total_tokens and model_context_window, with the Codex TUI baseline. Ordinal, token counters and context metadata are processed locally; no new write paths, subprocesses or network access. Legacy inherited history and full coverage remain unverified.

## 0.8.2 — compressed rollouts

Both sessions and archived_sessions accept rollout-*.jsonl and rollout-*.jsonl.zst. Native Node Zstandard streaming (Node >=22.15.0) requires no external process, temporary files or additional dependency. Failed decompression excludes the entire file and increments readFailures. Existing thread reconciliation deduplicates copies across formats. Physically deleted history is intentionally not retained. Coverage remains partial.

## 0.8.3 — Agent fallback

Confirmed subagents without an explicit role are classified as `Subagent (unspecified)` after metadata reconciliation and parent-edge recovery. Unknown remains reserved for insufficient evidence. Model and token accounting are unchanged.

## 0.8.5 — Runtime version

The footer, MCP server and app initialization use the package.json version read once at startup relative to the installed module. Release packaging must derive plugin manifest version from the same package metadata.

## 0.9.0 — Incremental collection

Process-local cache of normalized usage; unchanged files are reused, growing plain rollouts resume from complete newline boundaries, changed compressed files are reread, and deleted files are evicted. Append detection assumes append-only rollout writers and checks inode and hashed boundary samples; arbitrary middle rewrites combined with growth are not guaranteed detectable. Refresh options: 5s, 30s, 1m, 5m, 15m, Sleep. Preferences use UI localStorage when available. No raw conversation cache.


## 1.0.1 Model Awareness
Replaces the 1.0.0 subprocess entirely with read-only `$CODEX_HOME/models_cache.json` (default ~/.codex). Reads only fetched_at, models[].slug and visibility for analytics; other fields transiently parsed but not retained. Rejects symlinks, oversized (>2MB), malformed, duplicate or stale (>1h) catalog. Refresh at most once per minute; no child process or direct network. Compare numeric versions within known classes, including major-only versions; visible list targets only. Debug adds modelAwareness status/count/expiry. Catalog availability is not entitlement proof. Core live acceptance passed in 1.0.1; negative catalog scenarios remain unverified.

## Tag-driven publication
Ordinary main pushes run quality checks only. Push stable tag vX.Y.Z matching package.json to run quality gates, package, isolated smoke test and publish to release. No force push. Local packaging: npm run package; node scripts/smoke-package.mjs. Generated package uses compiled JS core and native MJS server; no strip-types flag.

Release workflow manual dispatch is a package-only dry run; it never publishes. Ordinary CI skips the opt-in packaged-runtime test; release always executes smoke-package.mjs directly.

## 1.1.0 — Polling and resource lifecycle (development)
Polling stops on observable hidden/Sleep/pagehide states; active visibility restores it. Explicit filter/debug refresh remains available in Sleep. A 30-second response watchdog stops automatic requests until the outstanding response arrives; it does not cancel server work. If no response arrives, recreate the panel. Host visibility notifications are not guaranteed. Each MCP process lazily owns a collector; after five minutes without active usage requests its reference is released, and the next request scans cold. A 15-minute refresh interval therefore normally scans cold. No forced GC or process termination; RSS may not decrease immediately. Debug lifecycle fields include PID, cacheState, idleMs, idleTimeoutMs, evictions and collectorGeneration; existing scan totals are per collector generation. Debug requests themselves count as activity, so a response normally reports a warm cache. Real ChatGPT.app lifecycle verification remains pending.

## 1.1.0 — Dashboard states (development)
Loading and refreshing are distinct; same-filter refresh keeps the last snapshot, while filter changes clear it and invalidate older responses by revision. Successful zero totals mean no recorded usage, not proof of complete history. Unavailable data clears the dashboard; transport errors/timeouts label retained data as previous and hide outdated-model warnings. Invalid responses are errors. No aggregation changes.

## 1.1.0 — Compact token formatting (development)
Token counts use K/M/B/T with up to two decimals, trailing zeros removed and promotion at rounded 1000. Exact chart tooltip counts are unchanged. Invalid or unsafe integer counts display a dash. T is the largest supported suffix; accounting is unchanged.

## Current development baseline
Published version: 1.0.1. Next planned release: 1.1.0 (previously planned as 1.0.2). Earlier version-specific sections are historical, not current requirements. Runtime reads plain and Zstandard rollouts, optional state_5.sqlite and models_cache.json; no direct credentials, network or subprocess. UI preferences are stored in localStorage. Core 1.0.1 acceptance passed; 1.1.0 package and host acceptance pending.

## 1.1.0 — Architecture cleanup (development)
Production modules are separated into core, collector, server, shared and UI. The release package contains the generated self-contained UI, not browser source modules. Install from the prebuilt release ref, not the source tree. The historical POC has been retired; the production MCP entrypoint remains src/server/live-preview.mjs. CI compares collector snapshots and read counters against the pre-collector-refactor baseline. Host acceptance remains pending.
