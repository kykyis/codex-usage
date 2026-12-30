# Codex Usage 1.4.0-rc.1

Source: https://github.com/kykyis/codex-usage/commit/fa6344dd31684cdb70a4bb1cbe770dcde8c4d334

# Codex Usage

Local-first token usage dashboard for Codex Desktop.

<p align="center">
  <img src="docs/images/overview.webp" alt="Codex Usage dashboard showing token totals, cache hit ratio, context window and breakdowns" width="640">
</p>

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

### Chart distribution

Switch between Tokens, Models and Agents without requesting new usage data. Selection is saved locally. Model and agent colors follow total consumption rank across the selected interval, with a deterministic build-time palette.

**Tokens**

![Token categories](docs/images/chart-tokens.webp)

**Models**

![Model distribution](docs/images/chart-models.webp)

**Agents**

![Agent distribution](docs/images/chart-agents.webp)

Chart legends identify the current distribution. Rolling windows use fixed time boundaries with partial edge buckets; All time changes resolution at discrete history-size thresholds.

### Usage history and interactive details

![Agent consumption over time](docs/images/usage-history.webp)

Hover over a bar to inspect its exact token counts, or click to pin the tooltip.

<img src="docs/images/chart-tooltip.webp" alt="Detailed agent consumption tooltip" width="360">

### Outdated model indicators

Model breakdown highlights outdated models when applicable (Session scope only, with a selected time range of 7 days or less).

![Outdated models highlighted in red](docs/images/outdated-models.webp)

## Privacy

Reads Codex rollout files in `$CODEX_HOME/sessions` and `archived_sessions` (default `~/.codex`), plus optional read-only `state_5.sqlite` metadata and `models_cache.json`. It does not read credentials, modify Codex files or store conversation text. See [security details](docs/SECURITY.md) for limitations.

## Contributing

See the [contribution guide](docs/CONTRIBUTING.md) and [code style](docs/CODE_STYLE.md) before submitting changes. See the [architecture direction and extension guide](docs/ARCHITECTURE.md) for the target design.

## Development

```bash
npm ci
npm run check
npm test
npm run package
node scripts/smoke-package.mjs
```

See [debug commands](DEBUG.md), [regression checks](docs/REGRESSION.md) and [changelog](CHANGELOG.md). Releases are published from matching stable `vX.Y.Z` tags after checks and desktop acceptance.

## Execution view (in development)

Choose **Grouped** (default), **Timeline**, or **By turn**. By turn nests Code Cells and standalone events under observed thread-local turns. Headers show recorded lifecycle status, duration, TTFT and model context window when available. Unresolved ownership stays unassigned; cross-turn cell associations remain navigable references rather than duplicate events. Completed describes the turn terminal record, not success of every operation. Missing duration is unknown; error content is not displayed.

The Execution tab displays saved execution history of saved rollout events for the current thread and its agents. Expand rows to inspect recorded scripts, arguments and results. Character counts describe saved text, not token savings. Newest events appear first by default; change the order or filter by event type. Select a related agent to inspect its own history. Details support original-text copying, wrapping, JSON formatting and bounded syntax highlighting. Simple single-line scripts may receive display-only line breaks; complex syntax is left unchanged. Grouped mode uses exact call links and inferred CodeCell membership where supported by recorded lifecycle evidence; ambiguous and unlinked events remain visible. Inferred membership is not a verified runtime call tree. Script details load independently from group children. Refresh restores previously loaded page depth on a compatible source where possible, not an identical event set or scroll position. Process references are static literal references, not recorded polling calls. Observed terminal sessions describe historical snapshots, not live processes. Web and agent operations display saved events; agent navigation requires an allowed thread ID or a unique recorded path. Separate call and activity records are retained when identity is unproven. No script execution. Tool output may contain sensitive data; inspect locally and share carefully. See [security notes](docs/SECURITY.md).

## Preview channel

Release candidates use tags such as `v1.3.0-rc.1` and publish to the packaged `preview` branch after CI. Stable tags publish to `release` from main history only. To test a candidate, change the marketplace `ref` from `release` to `preview` and refresh the plugin. Switch back to `release` for stable builds.

Source manifests retain `0.0.0-local`. Release tags supply the actual version at build time; generated UI, package and plugin metadata use that version. No manual version bump is required.

# Collector diagnostics

In the plugin frame's DevTools console: `codexUsage.debug.enable()` enables logging on refresh; `codexUsage.debug.stats()` returns the latest received snapshot (or null); `codexUsage.debug.fullReload()` queues a cold collection; `codexUsage.debug.disable()` disables logging. Commands use the existing refresh queue and require a visible connected panel. Metrics count logical rollout bytes including boundary samples, not SQLite or physical disk I/O. Heap usage is process-wide. Counters are cumulative per MCP process; lastScan is per collection. No paths or raw history are returned. Debug mode is not persisted.
