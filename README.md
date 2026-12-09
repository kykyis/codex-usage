# Codex Usage

Experimental 0.8.0 live preview for Codex Desktop. Not a complete or validated release.

## Installation
Add marketplace https://github.com/kykyis/codex-usage with Git ref release. Update marketplace, reinstall Usage, restart Codex, open Usage from the thread side-panel + menu. Node.js >=22 on PATH is required; no npm install or local build for the packaged preview.

## Security & Privacy
Reads only rollout-*.jsonl under $CODEX_HOME/sessions and $CODEX_HOME/archived_sessions (default ~/.codex). Extracts session ID, cwd, candidate agent role and parent ID, model, timestamps and usage counters. Raw conversation lines transiently pass through parsing; they are not retained or returned. No auth.json, SQLite, writes, external requests, telemetry or child processes. Path and symlink checks are best effort, not an OS sandbox. Normalized events are buffered in memory. MCP accepts scope and period only; thread identity comes from host metadata.

## Limitations
Full scan on open, filter changes and every 30 seconds while visible; no incremental offsets yet. Real log schema and coverage are unverified. Context window and model warnings unavailable. Project identity uses root cwd. No quota metrics. No runtime npm dependencies. See docs/LOCAL_COLLECTOR.md and docs/SECURITY.md on main.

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
