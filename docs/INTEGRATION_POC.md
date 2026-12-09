# Integration PoC checklist

**Status: NOT STARTED.** The current repository contains only the TypeScript bootstrap and metric tests.

## Official mechanism to verify

OpenAI MCP Extensions specify a thread entrypoint using tool metadata `openai/ui.entrypoints: [{ "type": "thread" }]` and an MCP App resource. See:
- https://developers.openai.com/plugins/build/extensions
- https://github.com/openai/mcp-extensions/blob/main/docs/spec.md
- https://developers.openai.com/plugins/build/app-quickstart

A hypothetical descriptor (illustrative, **not installed or executable**):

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
- [ ] Register local stdio MCP server and confirm it advertises one `Usage` entrypoint.
- [ ] Confirm it appears in the actual right-side tab menu and opens without an LLM turn.
- [ ] Confirm current active thread ID can be obtained correctly, including thread switches.
- [ ] Confirm project resolution and parent-child agent relationships are available or specify fallback.
- [ ] Confirm UI-to-server direct calls, lifecycle and update interval.
- [ ] Verify extension still works when user has exhausted their model quota.
- [ ] Verify filesystem access and permission model.
- [ ] Document exact install/uninstall commands and paths.
- [ ] Confirm no direct network traffic/telemetry from our plugin.

Do not silently fallback to DOM injection, Electron/app.asar patches or unofficial HTTP endpoints. If the desired tab position or active thread context is unsupported, report this as a product blocker before continuing.
