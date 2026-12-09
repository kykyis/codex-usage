
## 0.8.1
- Recursive agent graph with SQLite fallback.
- Conservative response attribution and duplicate reconciliation.
- Paginated inherited history exclusion and session context snapshot.
- Coverage remains partial; legacy inherited history is not verified.

## 0.8.2 — compressed rollouts

Both sessions and archived_sessions accept rollout-*.jsonl and rollout-*.jsonl.zst. Native Node Zstandard streaming (Node >=22.15.0) requires no external process, temporary files or additional dependency. Failed decompression excludes the entire file and increments readFailures. Existing thread reconciliation deduplicates copies across formats. Physically deleted history is intentionally not retained. Coverage remains partial.

## 0.8.3 — Agent fallback

Confirmed subagents without an explicit role are classified as `Subagent (unspecified)` after metadata reconciliation and parent-edge recovery. Unknown remains reserved for insufficient evidence. Model and token accounting are unchanged.

## 0.8.5 — Runtime version

The footer, MCP server and app initialization use the package.json version read once at startup relative to the installed module. Release packaging must derive plugin manifest version from the same package metadata.
