# Session index

`src/core/session-index.ts` indexes reconciled sessions and parent-child edges.

- Session: active thread and recursive descendants; unavailable without a known thread or child edge.
- Project: sessions with the same resolved project ID. The collector uses root cwd, not Git repository identity or worktree equivalence. Children inherit an unambiguous project from ancestors.
- Global: all known sessions and reachable descendants.

Explicit project metadata takes precedence over inherited metadata. Conflicting inherited projects are unavailable. Traversal terminates on cycles and deduplicates IDs.

The collector enriches rollout metadata with optional state_5.sqlite thread rows and parent edges. JSONL parent evidence wins on conflict; additional cyclic SQLite edges are rejected. SQLite edges can bridge missing rollout files but cannot create usage. Confirmed subagents lacking a role receive Subagent (unspecified), displayed as Subagent; insufficient evidence remains Unknown.

Scope availability does not imply complete local coverage.
