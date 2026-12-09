# Codex Usage 0.9.1

Install via Git marketplace, release branch. Node >=22.15.0. Incremental in-memory collection, configurable refresh and opt-in diagnostics. Deleted history is not retained. Coverage remains partial. Append detection assumes append-only writers. Source: https://github.com/kykyis/codex-usage/commit/39750ec4b81cc702e6e440b636bcf440fd3027f5

# Collector diagnostics

In the plugin frame's DevTools console: `codexUsage.debug.enable()` enables logging on refresh; `codexUsage.debug.stats()` returns the latest received snapshot (or null); `codexUsage.debug.fullReload()` queues a cold collection; `codexUsage.debug.disable()` disables logging. Commands use the existing refresh queue and require a visible connected panel. Metrics count logical rollout bytes including boundary samples, not SQLite or physical disk I/O. Heap usage is process-wide. Counters are cumulative per MCP process; lastScan is per collection. No paths or raw history are returned. Debug mode is not persisted.
