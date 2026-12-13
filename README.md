# Codex Usage 1.2.1

Source: https://github.com/kykyis/codex-usage/commit/5f3f72bed0029209fe6d1227ca4a054a2790e3dd

# Codex Usage

Local-first token usage dashboard for Codex Desktop.

## Install

1. Add [this repository](https://github.com/kykyis/codex-usage) as a Git marketplace with ref `release`.
2. Update the marketplace, install **Usage**, and restart Codex Desktop.
3. Open **Usage** from the thread side panel's **+** menu.

Requires Node.js **22.15.0+** on `PATH`. The prebuilt plugin needs no `npm install` or build.

## Features

- **Session / Project / Global** scopes and eight time ranges.
- Token totals and breakdowns by category, model and agent, with interactive charts.
- Session context usage when available.
- Configurable refresh (5s, 30s, 1m, 5m, 15m or Sleep) and saved UI preferences.
- Local read-only collection; no telemetry or network requests.

Usage reflects available local history, **not** authoritative billing, plan limits or complete quota consumption. Deleted or missing history cannot be recovered.

## Privacy

Reads Codex rollout files in `$CODEX_HOME/sessions` and `archived_sessions` (default `~/.codex`), plus optional read-only `state_5.sqlite` metadata and `models_cache.json`. It does not read credentials, modify Codex files or store conversation text. See [security details](docs/SECURITY.md) for limitations.

## Development

```bash
npm ci
npm run check
npm test
npm run package
node scripts/smoke-package.mjs
```

See [debug commands](DEBUG.md), [regression checks](docs/REGRESSION.md) and [changelog](CHANGELOG.md). Releases are published from matching stable `vX.Y.Z` tags after checks and desktop acceptance.

### Chart distribution
Switch between Tokens, Models and Agents without requesting new usage data. Selection is saved locally. Model and agent colors follow total consumption rank across the selected interval, with a deterministic build-time palette.

Chart legends identify the current distribution. Rolling windows use fixed time boundaries with partial edge buckets; All time changes resolution at discrete history-size thresholds.

# Collector diagnostics

In the plugin frame's DevTools console: `codexUsage.debug.enable()` enables logging on refresh; `codexUsage.debug.stats()` returns the latest received snapshot (or null); `codexUsage.debug.fullReload()` queues a cold collection; `codexUsage.debug.disable()` disables logging. Commands use the existing refresh queue and require a visible connected panel. Metrics count logical rollout bytes including boundary samples, not SQLite or physical disk I/O. Heap usage is process-wide. Counters are cumulative per MCP process; lastScan is per collection. No paths or raw history are returned. Debug mode is not persisted.
