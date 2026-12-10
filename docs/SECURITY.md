# Security and privacy inventory

## Current (bootstrap)

No Codex filesystem reads or writes. No auth access. No external network calls in application code. No child processes. No runtime telemetry. The developer can run `npm install` to install build tooling; package installation can use the configured npm registry.

## Proposed read-only allowlist for later milestones

| Source | Intended fields | Why |
| --- | --- | --- |
| `$CODEX_HOME/sessions/` | Usage counters, timestamps, thread ID, project metadata | Current usage |
| `$CODEX_HOME/archived_sessions/` | Usage counters and metadata | Historical usage |
| `$CODEX_HOME/state_*.sqlite` | Thread metadata, agent edges (if supported) | Project and recursive agent grouping |

Default `CODEX_HOME=~/.codex`. Actual paths and capabilities are **unverified**. No `auth.json`/API keys/OAuth. JSONL can contain prompts, responses, tool outputs and code, but only allowlisted analytics fields may be extracted; never retain raw conversations.

## Future extension constraints

- No arbitrary paths passed through MCP calls; canonicalize/validate read paths and symlinks.
- All access read-only. Source files are never modified.
- No analytics endpoints, CDN assets or external network calls from the plugin.
- If an official Codex model catalog API is used, note that the Codex host may perform its own remote requests.
- Any locally persisted preferences, caches, subprocesses and read paths must be added to README before enabling them.
- No claims of OS-level sandboxing without proof.

## Static integration probe
The probe reads stdin and writes stdout using newline-delimited JSON-RPC. It serves embedded HTML only, accepts no filesystem paths, does not read Codex data, and uses no network or child processes. Browser UI messages go only to its parent host. Tests launch the probe as a child process. No additional runtime dependencies.

## 0.0.3 diagnostic
Extracts only threadId/thread_id from host tool request metadata and returns it to the local UI. No persistence, logging or filesystem access. Direct calls use the existing parent-host message channel.

## 0.8.0 development collector (not enabled in release)
Reads rollout-*.jsonl under sessions and archived_sessions using internal CODEX_HOME configuration. Extracts session ID, cwd, candidate model and usage counters; raw lines transiently pass through JSON parsing. Historical initial reader scope: no SQLite. Current runtime also reads optional state_5.sqlite; no source writes, direct network or subprocesses. Symlink checks are best effort, not a sandbox. See LOCAL_COLLECTOR.md for outstanding safeguards.

## 0.8.1 development: agent and response metadata

The collector optionally opens `$CODEX_HOME/state_5.sqlite` with Node's built-in SQLite driver in read-only mode. It queries only `threads(id, agent_role, cwd)` and `thread_spawn_edges(parent_thread_id, child_thread_id)`. SQLite may access its WAL and shared-memory sidecars; the plugin does not issue database writes. Missing database, unsupported runtime or incompatible schema falls back to JSONL. No nickname, conversation text, credentials or historical model inference from the current thread model is requested.

JSONL response records contribute model attribution using explicit response model or matching turn metadata. Response IDs are deduplicated within each stream. When cumulative deltas exist, response records replace matching deltas only (same token categories, ordered timestamps within five seconds); unmatched cumulative usage is retained. This is a conservative heuristic, not verified request identity. Response-only streams use validated response records. No summation of both sources. Context remains unavailable pending verification of its semantics. Tests and release acceptance are pending.

## 0.8.1
Agent graph uses JSONL and optional read-only state_5.sqlite metadata; response attribution and duplicate reconciliation preserve validated usage. Session context uses last_token_usage.total_tokens and model_context_window, with the Codex TUI baseline. Ordinal, token counters and context metadata are processed locally; no new write paths, subprocesses or network access. Legacy inherited history and full coverage remain unverified.

## 0.8.2 — compressed rollouts

Both sessions and archived_sessions accept rollout-*.jsonl and rollout-*.jsonl.zst. Native Node Zstandard streaming (Node >=22.15.0) requires no external process, temporary files or additional dependency. Failed decompression excludes the entire file and increments readFailures. Existing thread reconciliation deduplicates copies across formats. Physically deleted history is intentionally not retained. Coverage remains partial.


## 1.0.1 Model Awareness
Replaces the 1.0.0 subprocess entirely with read-only `$CODEX_HOME/models_cache.json` (default ~/.codex). Reads only fetched_at, models[].slug and visibility for analytics; other fields transiently parsed but not retained. Rejects symlinks, oversized (>2MB), malformed, duplicate or stale (>1h) catalog. Refresh at most once per minute; no child process or direct network. Compare numeric versions within known classes, including major-only versions; visible list targets only. Debug adds modelAwareness status/count/expiry. Catalog availability is not entitlement proof. Core live acceptance passed in 1.0.1; negative catalog scenarios remain unverified.

## 1.1.0 lifecycle and diagnostics
Collector references are released after five minutes idle. Debug-only lifecycle reports PID, generation, cache state, idle duration and eviction count, alongside existing scan metrics; no paths or conversation content. No forced GC, shared daemon, persistent usage cache or additional runtime dependency. Earlier version-specific descriptions are historical.
