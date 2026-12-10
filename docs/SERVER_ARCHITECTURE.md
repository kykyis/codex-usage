# Server architecture

The compatibility entrypoint live-preview.mjs invokes main in server.mjs.
The composition root owns version loading, UI resource initialization, service creation and shutdown.

- mcp-transport.mjs: sequential newline-delimited JSON-RPC, notification handling and sanitized errors.
- mcp-dispatcher.mjs: protocol contracts, argument validation, thread metadata extraction and routing.
- usage-service.mjs: lazy collector lifecycle, refresh orchestration, model warnings and diagnostics.
- usage-query.mjs: session selection, time range and bucket aggregation.
- ui-resource.mjs: generated HTML resource only.

The transport has no collector dependency. The dispatcher calls the application service and UI resource; neither imports MCP transport. The usage pipeline temporarily re-exports queryUsage for existing consumers. Collector internals remain unchanged for Phase 3.

Existing tool names, protocol versions, app visibility metadata, resource URI and response shapes are retained. Unexpected internal errors are intentionally sanitized to JSON-RPC -32603; explicit protocol errors retain their existing codes. App visibility is host metadata, not independent authentication.

Tests cover transport framing, argument validation, internal error sanitization, isolated service orchestration and the actual stdio entrypoint. Package smoke runs in CI. Manual host acceptance and comparative performance measurement remain separate release gates.
