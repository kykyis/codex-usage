# Changelog

## 1.3.0 (unreleased)

- Add a local Execution timeline for saved tool calls, results, messages and agent activity.
- Add agent selection, newest-first ordering, event filters and paged history.
- Add expandable script, argument and output details with bounded highlighting, wrapping and explicit copy.
- Add Grouped CodeCell presentation with explicit inferred relations, independent lazy script details, and generation-aware page restoration.
- Add mode/order selectors, known-empty output handling, and recorded turn IDs.
- Add process IDs, exit codes, static process references and historical terminal observations.
- Add saved web and agent operations, filters and conservative agent navigation.
- Add By turn mode with explicit lifecycle ownership, optional TTFT and model window, nested pagination and cross-turn cell navigation.
- Publish release candidates to preview using tag-derived versions.

## 1.2.1

- Restore chart legend and align selector spacing.
- Anchor rolling buckets to absolute time; preserve exact period totals and pinned interval identity.
- Stabilize all-time resolution with discrete width changes.

Changes are listed newest first. Historical implementation details live in the repository's `docs/` directory and Git history.

## 1.2.0

- Added Tokens, Models and Agents chart distributions with persisted selection.
- Added a build-time deterministic 1000-color palette and ranked series colors.
- Added per-bucket distribution accounting and regression checks.

## 1.1.4

- Fixed tooltip positioning and behavior when scrolling, resizing or pinning.
- Removed the redundant chart legend.

## 1.1.3

- Kept pinned chart selections stable across refreshes.
- Improved tooltip dismissal, spacing and header alignment.

## 1.1.2

- Refined header/footer layout, cursor tooltips, chart pinning and focus styling.

## 1.1.1

- Polished responsive layout, selects, progress indicators and tooltips.
- Simplified chart details and subagent labels.

## 1.1.0

- Refactored core, collector, server and UI into separate modules.
- Added visibility-aware polling, collector idle eviction and clearer loading/error states.
- Added compact K/M/B/T token formatting and stronger regression/package checks.

## 1.0.1

- Replaced subprocess-based model discovery with read-only `models_cache.json` awareness.

## 1.0.0

- Introduced model-awareness functionality; superseded by the subprocess-free 1.0.1 implementation.

## 0.9.0

- Added incremental rollout collection, bounded normalized-usage caching and configurable refresh.
- Saved UI preferences locally.

## 0.8.5

- Unified runtime, plugin manifest and package version reporting.

## 0.8.3

- Added fallback classification for subagents without an explicit role.

## 0.8.2

- Added compressed `.jsonl.zst` rollout support.

## 0.8.1

- Added agent graph metadata and response-level model attribution with usage deduplication.
- Added session context calculation when source metadata is available.
