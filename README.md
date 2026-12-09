# Codex Usage

Experimental 0.8.0 live preview for Codex Desktop. Not a complete or validated release.

## Installation
Add marketplace https://github.com/kykyis/codex-usage with Git ref release. Update marketplace, reinstall Usage, restart Codex, open Usage from the thread side-panel + menu. Node.js >=22.6 on PATH (native TypeScript stripping) is required; no npm install or local build for the packaged preview.

## Security & Privacy
Reads only rollout-*.jsonl under $CODEX_HOME/sessions and $CODEX_HOME/archived_sessions (default ~/.codex). Extracts session ID, cwd, candidate agent role and parent ID, model, timestamps and usage counters. Raw conversation lines transiently pass through parsing; they are not retained or returned. No auth.json, SQLite, writes, external requests, telemetry or child processes. Path and symlink checks are best effort, not an OS sandbox. Normalized events are buffered in memory. MCP accepts scope and period only; thread identity comes from host metadata.

## Limitations
Full scan on open, filter changes and every 30 seconds while visible; no incremental offsets yet. Real log schema and coverage are unverified. Context window and model warnings unavailable. Project identity uses root cwd. No quota metrics. No runtime npm dependencies. See docs/LOCAL_COLLECTOR.md and docs/SECURITY.md on main.

## Development
Node >=22, npm ci, npm test. TypeScript core and vanilla Node/browser APIs. First complete working release will be 1.0.0.

Source commit: eab7dfc04040ef4d4c1c95eb649b7bf221114623
Packaging: native Node TypeScript stripping, experimental preview; not CI validated.
