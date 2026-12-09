# Codex Usage

Lightweight, local-first token analytics for Codex Desktop.

**Status:** Integration PoC — packaged static probe (0.0.2). Codex Desktop panel functionality is not yet verified; no Codex session data is read.

## Goal

A compact, English-only **Usage** tab in the Codex conversation side panel. Metrics are filtered by Scope (Session / Project / Global) and Period (1h / 3h / 12h / 24h / 7d / 30d / 1y / All time). Four non-overlapping token categories, cache hit ratio, current-session context window, stacked SVG bars, agent/model breakdowns and an optional outdated-model warning. No subscription quota widget.

Full product requirements: [codex-usage-analytics](https://github.com/kykyis/codex-usage-analytics).

## Design constraints

- Vanilla TypeScript + native Node.js/browser APIs. No React, Recharts, Tailwind or heavyweight runtime dependencies.
- Bundle all UI resources locally; use SVG/CSS for charts and progress bars.
- No LLM calls for analytics, no direct external requests or telemetry.
- Do not change Codex files or read authentication credentials.
- No path traversal or arbitrary filesystem path parameters in MCP tools.
- Keep everything small, readable, testable and documented.

## Repository layout

```text
src/
  core/          dependency-free analytics primitives
  ui/            vanilla web UI (planned after integration PoC)
  server/        local MCP server (planned after integration PoC)
test/            node:test unit tests
docs/            integration notes and privacy/access inventory
```

## Getting started

Requires Node.js >= 22 and npm. No runtime npm dependencies are required; TypeScript is a development dependency.

```bash
npm install --ignore-scripts
npm run check
npm test
npm run build
```

Build output goes to `dist/`. The bootstrap only builds and tests a small dependency-free metric library. Run `node src/server/poc.mjs` for the temporary stdio probe. It serves a static panel; host integration is not yet verified. No build is needed for the probe. Marketplace packaging is next.

## Security & Privacy

**Current bootstrap:** no filesystem reads of `~/.codex`, no child processes, no requests to external endpoints, no local data persistence.

**Planned candidate read-only data sources** (not yet implemented; verify formats and permissions during PoC):

| Directory / file | Why |
| --- | --- |
| `$CODEX_HOME/sessions/` | Per-session usage counters and timestamps |
| `$CODEX_HOME/archived_sessions/` | Historical usage |
| `$CODEX_HOME/state_*.sqlite` | Session/project metadata and agent relations, if available |

`CODEX_HOME` defaults to `~/.codex`. Session JSONL files may contain full conversation text or tool output; the future parser must extract only the necessary metadata/counters and never retain or expose message contents. Files such as `auth.json` are prohibited. The precise inventory of read paths, persisted cache/preferences, subprocesses, and Codex APIs must be updated before release. See [docs/SECURITY.md](docs/SECURITY.md).

## Integration

The marketplace in the `release` branch now uses the standard `plugins/codex-usage/.codex-plugin/plugin.json` and `.mcp.json` layout. To test, update the marketplace, reinstall Codex Usage, fully restart the desktop app and choose **Usage** from the thread side-panel `+` menu. The current probe still requires Node.js >=22 on `PATH`; no npm or local build is required.\n\nThe proposed mechanism is OpenAI MCP Extensions **thread entrypoint** (`openai/ui.entrypoints: [{type: "thread"}]`) with an MCP App. The host must actually support this in the installed desktop version. The first implementation milestone is to verify real panel placement, current-thread identity, lifecycle and operation without model quota. **Do not assume these are solved.**

- [Integration PoC](docs/INTEGRATION_POC.md)
- [OpenAI MCP Extensions spec](https://github.com/openai/mcp-extensions/blob/main/docs/spec.md)
- [OpenAI plugin extension documentation](https://developers.openai.com/plugins/build/extensions)
