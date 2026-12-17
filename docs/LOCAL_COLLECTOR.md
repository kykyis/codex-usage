# Local collector

The production MCP service reads local Codex history through src/collector. See [security](SECURITY.md) for the read allowlist and [architecture](COLLECTOR_ARCHITECTURE.md) for module ownership.

## Reading and reconciliation

Discovery recursively scans sessions and archived*sessions for rollout-*.jsonl and rollout-\_.jsonl.zst. Plain files commit only complete newline-terminated records. Compressed files use native Node Zstandard streaming; failed decompression excludes the file.

Normalized streams are grouped by thread ID. Identical histories and exact prefixes are reconciled to the longest compatible stream. Divergent token histories or conflicting cwd, parent or role metadata exclude the thread. Model conflicts clear attribution and count as gaps. Optional SQLite metadata enriches missing fields and parent edges.

## Incremental cache

Each collector maintains process-local normalized events and parser checkpoints. Unchanged files are reused using device, inode, size, mtime and ctime. Growing plain files resume at the previous complete record boundary only if device/inode and SHA-256 boundary samples match. Samples cover up to 4096 bytes at each boundary. Changed compressed files are reread.

A changed or failed read is retried once with a fresh checkpoint; persistent failures exclude the file. Cache entries are replaced on discovery, so deleted files are evicted. Concurrent collect calls share the pending scan. Full reload clears the cache and scans again.

Boundary sampling cannot detect every middle rewrite combined with append. There is no atomic cross-file snapshot, hard memory cap or persistent usage cache.

## Context and coverage

Session context uses the latest valid last_token_usage.total_tokens and model_context_window. Compaction clears the snapshot until a new count. The percentage uses a 12,000-token baseline; capacities at or below that baseline report 100%. Context is session-only and independent of the selected period.

Coverage is always marked incomplete. Missing metadata, conflicting streams, parsing gaps, read failures, discovery failures and parent-edge conflicts are tracked. Missing SQLite metadata falls back to rollouts. Deleted history cannot be recovered.

## Lifecycle

The service lazily creates a collector and releases its reference after five minutes idle. The next request scans cold. No forced GC or guaranteed RSS reduction. Diagnostics report scan counters, logical bytes read, cached files/events and process heap usage; counters reset with collector generation. See [debug commands](../DEBUG.md).
