# Session index — 0.0.6 (core)

Pure normalized metadata index. Session includes active thread and recursive descendants; Global includes known sessions and reachable children; Project matches explicit project IDs or unambiguous inherited project IDs. Explicit project metadata wins over inherited metadata. Conflicting inherited projects are unavailable. Unknown roles remain Unknown. Cycles and duplicate edges terminate without duplicate IDs. Duplicate session metadata must be reconciled by the source adapter before indexing.

Project identity, worktree equivalence, SQLite schema, JSONL metadata extraction and actual filesystem access remain unverified and are not implemented here. No new runtime dependencies or permissions. Scope selection availability does not imply complete local coverage. Tests use synthetic metadata.
