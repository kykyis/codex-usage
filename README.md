# Codex Usage 1.1.2

Source: https://github.com/kykyis/codex-usage/commit/e1dff6f9c5f4e231cac94c0e913dda415314f4fe

# Codex Usage

Local-first token analytics for Codex Desktop. Published version: 1.1.1; source candidate: 1.1.2 (desktop layout fixes).

## Installation

Add marketplace https://github.com/kykyis/codex-usage with Git ref `release`. Update marketplace, reinstall Usage, restart Codex, and open Usage from the thread side-panel + menu. Node.js >=22.15.0 on PATH is required. No npm install or local build for the prebuilt package.

## Features

Session, Project and Global scopes; eight time periods; token breakdown by category, agent and model; exact chart tooltips; session context when available. Coverage is partial, not quota accounting. Project identity uses root cwd.

Version 1.1.0 adds compact K/M/B/T formatting, explicit loading/refresh/error states, visibility-aware polling and five-minute idle collector eviction. Refresh options are 5s, 30s, 1m, 5m, 15m and Sleep. Preferences use localStorage. A 30-second watchdog does not cancel server work; reopen the panel if the response never arrives. Host visibility notifications are not guaranteed. RSS need not decrease immediately after eviction.

## Security & Privacy

Reads only rollout-*.jsonl and rollout-*.jsonl.zst under $CODEX_HOME/sessions and archived_sessions (default ~/.codex), optional read-only state_5.sqlite metadata and models_cache.json. SQLite may access WAL/SHM sidecars. No direct credentials reads, source writes, network, telemetry or runtime subprocesses. Raw conversation lines transiently pass through parsing; normalized usage is cached, not raw messages. Path checks are best effort, not an OS sandbox. MCP accepts scope, period and diagnostic flags; thread identity comes from host metadata.

Append detection uses inode and hashed boundary samples; arbitrary middle rewrites combined with growth are not guaranteed detectable. Model catalog availability is not entitlement proof. Deleted history is not retained. See docs/SECURITY.md and docs/LOCAL_COLLECTOR.md.

## Development and distribution

Node >=22.15.0; npm ci; npm run check; npm test; npm run build; npm run package; node scripts/smoke-package.mjs. No runtime npm dependencies. Production modules are separated into core, collector, server, shared and UI. The release includes compiled core and self-contained HTML, not browser source modules. See docs/COLLECTOR_ARCHITECTURE.md, docs/SERVER_ARCHITECTURE.md and docs/UI_ARCHITECTURE.md.

CI checks architecture, accounting against the independently compiled pre-refactor baseline, actual MCP-to-UI integration, security and isolated packaging. See docs/REGRESSION.md for evidence and limitations. Medium and Large benchmarks are available in the Collector benchmark workflow.

Stable tag vX.Y.Z matching package.json triggers publication to release after quality gates. Manual Release workflow dispatch builds a package without publishing. Main version changes also trigger package-only validation. Ordinary CI does not publish. Host acceptance is required before tagging.

See DEBUG.md for diagnostics and CHANGELOG.md for historical development notes.

# Collector diagnostics

In the plugin frame's DevTools console: `codexUsage.debug.enable()` enables logging on refresh; `codexUsage.debug.stats()` returns the latest received snapshot (or null); `codexUsage.debug.fullReload()` queues a cold collection; `codexUsage.debug.disable()` disables logging. Commands use the existing refresh queue and require a visible connected panel. Metrics count logical rollout bytes including boundary samples, not SQLite or physical disk I/O. Heap usage is process-wide. Counters are cumulative per MCP process; lastScan is per collection. No paths or raw history are returned. Debug mode is not persisted.
