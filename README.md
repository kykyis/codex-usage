# Codex Usage 1.0.0

Install via Git marketplace, release branch. Node >=22.15.0. Source: https://github.com/kykyis/codex-usage/commit/9126057716f328f5ed1ec2ee67a18f1befc9762b

# Codex Usage

1.0.0 local usage analytics for Codex Desktop. Coverage remains partial.

## Installation
Add marketplace https://github.com/kykyis/codex-usage with Git ref release. Update marketplace, reinstall Usage, restart Codex, open Usage from the thread side-panel + menu. Node.js >=22 on PATH is required; no npm install or local build for the packaged preview.

## Security & Privacy
Reads only rollout-*.jsonl under $CODEX_HOME/sessions and $CODEX_HOME/archived_sessions (default ~/.codex). Extracts session ID, cwd, candidate agent role and parent ID, model, timestamps and usage counters. Raw conversation lines transiently pass through parsing; they are not retained or returned. No direct auth.json reads, source writes, external requests or telemetry. SQLite and the official catalog subprocess are described below. Path and symlink checks are best effort, not an OS sandbox. Normalized events are buffered in memory. MCP accepts scope, period and optional diagnostic flags; thread identity comes from host metadata.

## Limitations
Incremental collection with configurable refresh; context available for Session when supported. Project identity uses root cwd. No quota metrics. No runtime npm dependencies. See docs/LOCAL_COLLECTOR.md and docs/SECURITY.md on main.

## Development
Node >=22, npm ci, npm test. TypeScript core and vanilla Node/browser APIs. First complete working release will be 1.0.0.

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

## 1.0.0 model awareness

For Session periods up to seven days, launches the official `codex app-server --listen stdio://` executable from PATH (no shell), sends initialize/initialized/model/list only, and terminates the child after completion or five seconds. Catalog is in memory for one hour; failed requests retry after one minute. Reads catalog id, model, displayName, hidden and upgrade only. No direct plugin network requests or credential reads; the official child may use its normal configuration, credentials, local storage and service requests. Catalog is not proof of account entitlement. Missing CLI, unsupported names or unavailable catalog suppress warnings. No inference turns or automatic model switching. Desktop catalog integration remains to be verified.

# Collector diagnostics

In the plugin frame's DevTools console: `codexUsage.debug.enable()` enables logging on refresh; `codexUsage.debug.stats()` returns the latest received snapshot (or null); `codexUsage.debug.fullReload()` queues a cold collection; `codexUsage.debug.disable()` disables logging. Commands use the existing refresh queue and require a visible connected panel. Metrics count logical rollout bytes including boundary samples, not SQLite or physical disk I/O. Heap usage is process-wide. Counters are cumulative per MCP process; lastScan is per collection. No paths or raw history are returned. Debug mode is not persisted.
