# Security and privacy

## Runtime read inventory

Codex home is configured internally through CODEX_HOME (default ~/.codex). MCP arguments cannot supply filesystem paths.

| Source                           | Data used                                                                                                                                                   |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| sessions/ and archived_sessions/ | rollout-_.jsonl and rollout-_.jsonl.zst: timestamps, token counters, session/parent IDs, cwd, roles, model/turn/response IDs, ordinals and context metadata |
| state_5.sqlite                   | threads(id, agent_role, cwd); thread_spawn_edges(parent_thread_id, child_thread_id)                                                                         |
| state_5.sqlite-wal and -shm      | SQLite sidecars may be accessed by the read-only database driver                                                                                            |
| models_cache.json                | fetched_at, models[].slug and visibility                                                                                                                    |
| Installed package assets         | Package version and generated UI HTML                                                                                                                       |

No direct credential or auth.json reads, source-file writes, runtime subprocesses, external network requests, telemetry, CDN assets or persistent conversation cache. Raw JSONL lines and model catalog contents pass transiently through parsing; normalized usage and metadata are retained in memory. Execution additionally retains selected saved event bodies in its idle-evicted process-local snapshot. UI preferences use localStorage.

## Filesystem safeguards

Discovery skips symlinks and validates canonical directories. Rollout readers check containment, canonical paths and regular files, opening read-only with O_NOFOLLOW and O_NONBLOCK. SQLite uses fixed queries and readOnly:true; existing sidecars must be regular non-symlink files. Missing or incompatible database metadata falls back to JSONL.

The model catalog is rejected if malformed, duplicated, future-dated, at least one hour old, larger than 2,000,000 bytes or unsafe to open. Refresh attempts are spaced by at least one minute. Catalog visibility is not proof of model entitlement.

These are best-effort checks, not an OS sandbox or a guarantee against concurrent filesystem replacement. SQLite may interact with WAL/SHM sidecars. No hard memory cap is enforced.

## MCP and diagnostics

The local stdio server accepts only declared tool arguments (scope, period, debug, fullReload for usage_stats; agentId, generation, before, limit, eventId and offset as applicable to execution endpoints). Thread identity comes from host request metadata. App visibility is host metadata, not independent authentication. UI communicates through the parent host. Unexpected internal errors are sanitized.

Debug responses contain scan and lifecycle metrics, not raw conversation content or filesystem paths. Collector references are released after idle timeout; no forced memory erasure or GC is promised.

## Development rules

Document new read paths, writes, subprocesses or network behavior here and in the README. Validate external data and keep conversation bodies and secrets out of logs and persisted state. Development tooling and CI may access package registries and GitHub; these are not plugin runtime network operations.

## Execution view

Execution is opt-in via the panel tab. It reads saved user/assistant messages, tool arguments and outputs, command results, file changes and agent activity from the selected rollout. Header metadata is read for agent discovery. Hidden reasoning and system/developer messages are not displayed. Encrypted agent message bodies are unavailable. Tool output can contain secrets: this is a local inspection feature, not a general-purpose secret redactor.

Execution endpoints accept thread/event identifiers and bounded pagination parameters, not paths. The selected agent must be the host thread or an explicitly linked descendant. Detail text is rendered as text, never executed. No raw bodies are persisted or included in diagnostic summaries. The selected snapshot is process-local and idle-evicted. Append detection uses bounded fingerprints, not complete integrity verification.

Execution source limits are 128 MiB plain/decoded and 16 MiB compressed; these are read limits, not heap guarantees. The UI uses textContent for saved content, does not execute scripts, and stores only display preferences in localStorage. Syntax highlighting is bounded to 32,000 UTF-16 code units per block; larger loaded blocks remain plain text. Clipboard copying is explicit and host-dependent.
