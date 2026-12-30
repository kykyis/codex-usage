# Codex Usage

Local-first usage analytics and execution inspector for Codex Desktop.

Inspect recorded token consumption, understand model and agent activity, and explore saved execution history directly from the thread side panel.

<p align="center">
  <img src="docs/images/overview.webp" alt="Codex Usage dashboard showing token totals, cache hit ratio, context window and breakdowns" width="640">
</p>

## Install

1. Add [this repository](https://github.com/kykyis/codex-usage) as a Git marketplace with ref `release`.
2. Update the marketplace, install **Usage**, and restart Codex Desktop.
3. Open **Usage** from the thread side panel's **+** menu.

Requires Node.js **22.15.0+** on `PATH`. The prebuilt plugin needs no `npm install` or build.

For release candidates, use the `preview` marketplace ref instead.

## Usage analytics

- **Session / Project / Global** scopes and eight time ranges, from one hour to all recorded history.
- Token totals, cache hit ratio, model and agent breakdowns, and session context usage when available.
- Interactive charts with exact counts, pinned tooltips and saved display preferences.
- Configurable refresh: 5s, 30s, 1m, 5m, 15m or Sleep.

Usage reflects available local history, **not** authoritative billing, plan limits or complete quota consumption. Deleted or missing history cannot be recovered.

### Chart distributions

Switch between Tokens, Models and Agents without requesting new usage data. Selection is saved locally.

**Tokens**

![Token categories](docs/images/chart-tokens.webp)

**Models**

![Model distribution](docs/images/chart-models.webp)

**Agents**

![Agent distribution](docs/images/chart-agents.webp)

### Usage history

![Agent consumption over time](docs/images/usage-history.webp)

Hover over a bar to inspect exact token counts, or click to pin the tooltip.

<img src="docs/images/chart-tooltip.webp" alt="Detailed agent consumption tooltip" width="360">

### Model awareness

Outdated model indicators are available in Session scope with a selected time range of seven days or less, when suitable local model metadata is available.

![Outdated models highlighted in red](docs/images/outdated-models.webp)

## Execution inspector

Explore saved messages, tool calls and outputs, shell commands, MCP operations, file changes, web activity and related agents in the **Execution** tab.

### Three ways to explore history

| View       | Description                                                               |
| ---------- | ------------------------------------------------------------------------- |
| By turn    | Organize events by recorded conversation turns and lifecycle information. |
| By request | Group related calls and results using recorded links and inferred cells.  |
| By action  | Inspect individual saved events in chronological or reverse order.        |

### Navigation and details

- Filter by event type and select a related agent.
- Expand groups and load older history with independent root and nested ordering.
- Follow recorded references across turns, cells and linked agents.
- Inspect scripts, arguments and results with lazy detail loading, wrapping, JSON formatting and bounded syntax highlighting.
- Copy original saved text explicitly; display formatting does not modify the source.

Execution is a historical inspector, not a live process monitor or a script runner. Inferred grouping is not a verified runtime call tree. Missing or encrypted content may be unavailable. Recorded turn completion does not imply that every operation succeeded.

## Local-first by design

The plugin reads documented Codex history and optional local metadata. It does not send telemetry, make external runtime network requests, read credentials or modify Codex history. Usage and selected execution snapshots are held in memory; conversation bodies are not persistently cached by the plugin.

Execution output may contain sensitive information. Inspect locally and review screenshots or copied text before sharing. See [security details](docs/SECURITY.md) for filesystem safeguards, read limits and other limitations.

## Performance and architecture

Incremental collection, bounded caches, lazy execution details and idle-aware polling reduce unnecessary work. The collector, core, server and UI are separated by explicit module boundaries.

Comparative regression benchmarks exercise up to one million usage records across 5,000 sessions and 50,000 execution events per session. See [regression checks](docs/REGRESSION.md) for methodology and [architecture](docs/ARCHITECTURE.md) for design and extension guidance.

## Release channels

| Marketplace ref | Channel                                  |
| --------------- | ---------------------------------------- |
| `release`       | Stable builds                            |
| `preview`       | Release candidates, such as v1.4.0-rc.1 |

Change the marketplace ref and refresh the plugin to switch channels. Stable releases are published from main history after acceptance; release candidates support desktop validation before stable publication.

## Development

```bash
npm ci
npm run verify
```

The verification command runs formatting, strict lint, type checks, tests, package build and packaged smoke checks.

See [contributing](docs/CONTRIBUTING.md), [code style](docs/CODE_STYLE.md), [debug commands](DEBUG.md), [regression checks](docs/REGRESSION.md) and [changelog](CHANGELOG.md).

Source manifests retain `0.0.0-local`. Release tags supply the actual version at build time.
