# Local collector — 0.8.0 first slice

Internal, not wired to MCP or UI. Uses Node built-ins; discovers rollout-*.jsonl under CODEX_HOME/sessions and archived_sessions only. Reads streams from the beginning, extracts session ID, cwd, candidate turn_context.model and normalized usage. No raw conversation retention. Symlinks skipped/rejected, regular files only; checks are best effort and not an OS sandbox or race-proof against concurrent directory replacement. No SQLite yet. Actual log format and model attribution remain unverified. Full scan, final unterminated line handling, cross-file deduplication, bounded line size, coverage reporting, incremental offsets and project/agent resolution need further work before enabling live totals. No release change.

## Second slice
Candidate session_meta.source.subagent.thread_spawn parent_thread_id and agent_role are extracted; schema not yet verified on real logs. Reconciliation accepts identical normalized event sequences or exact prefixes, chooses the longest, rejects divergent copies and conflicting metadata. Root cwd is a provisional project identity; children inherit via edges. No SQLite access. Reconciliation currently buffers normalized events and is not wired to the live UI. Coverage is explicitly incomplete until real schema and discovery are validated. Five synthetic tests added.

## Third slice
usage-pipeline.mjs connects discovery, reader, parser, reconciliation, session index and aggregation. Internal snapshot and query APIs; no MCP exposure yet. Rolling periods use fixed durations (year=365 days); All time starts at earliest selected event or now-1ms for empty data. Failed files are excluded with sanitized coverage counters. Missing home is unavailable. Coverage remains incomplete; context is null. Full scan and buffered events are development-only, not suitable for 3-second polling. Two end-to-end synthetic tests added. Runtime packaging and real log validation pending.

## 0.8.0 Desktop smoke acceptance (2026-12-09)
User screenshots confirm installed release renders non-mock local statistics in Session, Project and Global, All time and 12 hours. Model IDs gpt-6.2-sol and codex-auto-review are observed. Main agent and Unknown roles appear; auto-review usage matches Unknown totals in shown project/global views, but parent linkage and role semantics remain unverified. Context unavailable as designed. Absolute accuracy, complete coverage, recursive descendants, refresh cadence and CI are not yet verified. Next: incremental collector, sanitized schema diagnostics, context snapshot and role attribution. No raw user logs or screenshots committed.

## 0.8.1 development: agent and response metadata

The collector optionally opens `$CODEX_HOME/state_5.sqlite` with Node's built-in SQLite driver in read-only mode. It queries only `threads(id, agent_role, cwd)` and `thread_spawn_edges(parent_thread_id, child_thread_id)`. SQLite may access its WAL and shared-memory sidecars; the plugin does not issue database writes. Missing database, unsupported runtime or incompatible schema falls back to JSONL. No nickname, conversation text, credentials or historical model inference from the current thread model is requested.

JSONL response records contribute model attribution using explicit response model or matching turn metadata. Response IDs are deduplicated within each stream. When cumulative deltas exist, response records replace matching deltas only (same token categories, ordered timestamps within five seconds); unmatched cumulative usage is retained. This is a conservative heuristic, not verified request identity. Response-only streams use validated response records. No summation of both sources. Context remains unavailable pending verification of its semantics. Tests and release acceptance are pending.

## Graph, inherited history and context snapshot

SQLite edges bridge missing rollout files without inventing usage. JSONL parent evidence takes precedence on conflicts, which are counted. Duplicate streams reconcile token amounts independently of model labels. Paginated child records below subagent_history_start_ordinal are excluded (upstream rollout/src/ordinal.rs). Context uses the latest last_token_usage.total_tokens and model_context_window with the upstream TUI 12000-token baseline; compaction invalidates the snapshot until a new count. Context is session-only and independent of the selected period. Legacy inherited history without an ordinal boundary remains unverified. Full coverage is not claimed.

## 0.8.2 — compressed rollouts

Both sessions and archived_sessions accept rollout-*.jsonl and rollout-*.jsonl.zst. Native Node Zstandard streaming (Node >=22.15.0) requires no external process, temporary files or additional dependency. Failed decompression excludes the entire file and increments readFailures. Existing thread reconciliation deduplicates copies across formats. Physically deleted history is intentionally not retained. Coverage remains partial.

### Concurrent file changes
Plain JSONL readers defer unterminated records. The incremental collector retries a failed or changed read once from a fresh checkpoint, then reports a read failure and evicts the entry. Boundary hashes detect many rewrites but cannot prove an unchanged middle when a file grows; arbitrary in-place middle edits combined with append are outside the append-only optimization contract. No atomic snapshot across files is promised.

## 1.1.0 lifecycle
The collector is lazy and process-local; a single unref'ed timer releases it after five minutes idle measured from completion of the last active operation. The next request scans cold. Scan totals are per collector generation; lifecycle counters are process-local. No hard memory cap or guaranteed RSS reduction. Earlier development milestones are historical.
