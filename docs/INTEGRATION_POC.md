# Codex Desktop integration

The original static proof of concept was retired in 1.1.0. This document describes the production integration; historical experiments remain in Git history.

The local stdio MCP server exposes usage_probe (native Usage thread entrypoint) and usage_stats (local dashboard data). The entrypoint advertises an MCP App resource and openai/ui thread metadata. The browser initializes through the parent host and calls usage_stats directly. Active thread identity comes from threadId or thread_id in host tool metadata; Session and Project are unavailable without it.

Install the prebuilt marketplace from the release ref as described in the [README](../README.md). Marketplace configuration is under .agents/plugins/marketplace.json; the plugin lives under plugins/codex-usage with .codex-plugin/plugin.json and .mcp.json. The production entrypoint is src/server/live-preview.mjs inside the installed plugin.

Native tab installation, direct calls and distinct thread IDs were confirmed during earlier desktop acceptance. Host visibility notifications and behavior under exhausted model quota are not guaranteed by the implementation. Do not patch Electron/app.asar, inject into host DOM or use unofficial HTTP endpoints as a fallback.

See [server architecture](SERVER_ARCHITECTURE.md) and [regression checks](REGRESSION.md).
