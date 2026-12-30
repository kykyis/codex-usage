# Server architecture

src/server/live-preview.mjs invokes main in server.mjs. The composition root loads the version and UI resource, creates the service and handles shutdown.

- mcp-transport.mjs: sequential newline-delimited JSON-RPC, notifications and sanitized errors.
- mcp-dispatcher.mjs: MCP 2025-11-25 handshake, tool/resource contracts, argument validation and host thread identity.
- usage-service.mjs: lazy collection, refresh orchestration, model warnings and diagnostics.
- idle-resource.mjs: process-local collector ownership and five-minute idle eviction.
- usage-query.mjs: session selection, time range and bucket aggregation.
- model-awareness.mjs: validated local model catalog and version comparison.
- ui-resource.mjs: generated HTML resource.

Transport does not depend on the collector. Dispatcher calls the service and resource; the service loads collector and query modules. Unexpected errors are sanitized to JSON-RPC -32603; explicit protocol errors retain their codes.

usage_stats requires scope and period; debug and fullReload are optional booleans. Missing host thread identity makes non-Global requests unavailable. Model warnings are limited to Session and periods up to seven days. Only recognized gpt version/class names are compared against newer visible catalog entries in the same class. Unknown models are not guessed.

App visibility is host metadata, not authentication. See [security](SECURITY.md) and [regression](REGRESSION.md).

## Execution service

- `execution-service.mjs`: orchestration, cache ownership and request dispatch.
- `execution-catalog.mjs`: authorized agent catalog, target resolution, file signatures and read limits.
- `execution-source.mjs`: source selection and reconciliation.
- `execution-snapshot.mjs`: snapshot loading and generation identity.
- `execution-projection.mjs`: timeline, grouped and turn projections and pagination.
- `execution-detail.mjs`: detail chunks and agent navigation metadata.

Source selection and snapshot loading share the same size limits. Agent navigation must retain the catalog authorization boundary.
