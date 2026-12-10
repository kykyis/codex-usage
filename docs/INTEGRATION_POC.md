# Integration PoC checklist

**Historical record:** the static stdio probe was retired during 1.1.0 refactoring. Run the production server via `node src/server/live-preview.mjs` after building. The following notes describe the original experiment. The temporary dependency-free transport implements the legacy MCP 2025-11-25 handshake, tool discovery/call and static UI resource. It is not a full SDK or a production server. The UI attempts the MCP Apps handshake; thread identity is not yet available. Next: marketplace packaging and runtime verification.

## Official mechanism to verify

OpenAI MCP Extensions specify a thread entrypoint using tool metadata `openai/ui.entrypoints: [{ "type": "thread" }]` and an MCP App resource. See:
- https://developers.openai.com/plugins/build/extensions
- https://github.com/openai/mcp-extensions/blob/main/docs/spec.md
- https://developers.openai.com/plugins/build/app-quickstart

The probe advertises the following metadata pattern:

```json
{
  "_meta": {
    "ui": { "resourceUri": "ui://codex-usage/dashboard" },
    "openai/ui": { "entrypoints": [{ "type": "thread" }] }
  }
}
```

## Acceptance gates

- [ ] Verify which Codex Desktop release supports opening a local thread entrypoint.
- [x] Register local stdio MCP server and confirm it advertises one `Usage` entrypoint.
- [x] Confirm it appears in the actual right-side tab menu and opens without an LLM turn.
- [x] Confirm current active thread ID can be obtained correctly, including thread switches.
- [ ] Confirm project resolution and parent-child agent relationships are available or specify fallback.
- [ ] Confirm UI-to-server direct calls, lifecycle and update interval.
- [ ] Verify extension still works when user has exhausted their model quota.
- [ ] Verify filesystem access and permission model.
- [ ] Document exact install/uninstall commands and paths.
- [ ] Confirm no direct network traffic/telemetry from our plugin.

Do not silently fallback to DOM injection, Electron/app.asar patches or unofficial HTTP endpoints. If the desired tab position or active thread context is unsupported, report this as a product blocker before continuing.

## Packaging diagnosis (2026-12-09)
The first release used incorrect root-level `plugin.json` and `mcp.json` and marketplace `source.path: "./"`. Codex listed the installed plugin but did not show the Usage entrypoint. We compared with the installable example [nnixaa/codex-usage-plugin](https://github.com/nnixaa/codex-usage-plugin) and updated to `plugins/codex-usage/.codex-plugin/plugin.json`, `plugins/codex-usage/.mcp.json`, `plugins/codex-usage/dist/server.mjs`, and marketplace `source.path: "./plugins/codex-usage"`. This corrects package discovery, but runtime and host functionality remain unverified. Next test: marketplace upgrade + reinstall and restart Codex, then use thread side-panel '+' to add Usage. If absent, inspect Node runtime and replace temporary transport with SDK.

## 0.0.2 host result
User screenshots confirm marketplace installation, native Usage tab and UI handshake. 0.0.3 adds a manual direct-call probe and extracts only threadId/thread_id from request metadata; no filesystem reads. Host metadata and quota-independent direct calls remain to be verified.

0.0.3: user screenshots confirmed direct calls and distinct thread IDs in two threads. 0.0.4: mock dashboard, no session reads. Lifecycle and quota checks still pending.
