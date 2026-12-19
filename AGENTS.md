# Development rules

## Implementation

- Follow [CONTRIBUTING.md](docs/CONTRIBUTING.md). Submit changes to main only through pull requests.

- Follow [CODE_STYLE.md](docs/CODE_STYLE.md) for formatting, readability and decomposition.
- Keep modules focused and dependencies directional: UI, server, core, collector and shared contracts.
- Use strict TypeScript and built-in Node/browser APIs; avoid unnecessary runtime dependencies or frameworks.
- Keep filesystem IO, usage aggregation and UI formatting separate.
- Preserve incremental collection, bounded caches and idle-aware polling.
- Deduplicate usage sources and parent/child agent records; never present missing data as zero.
- Use English for UI text.

## Security

- Read only documented Codex history and metadata paths; never credentials or arbitrary user-supplied paths.
- Do not modify Codex data, send telemetry, persist conversation bodies or log secrets.
- Validate MCP inputs and filesystem metadata.
- Document changes to file access, writes, subprocesses or network behavior in `docs/SECURITY.md` and the README.

## Verification and releases

- Run `npm run check`, `npm test` and `npm run build` for completed changes; report any skipped checks.
- Add focused regression tests for parsing, accounting, validation and package integration.
- Keep release evidence in `docs/REGRESSION.md`. Test the packaged MCP entrypoint, not only development sources.
- Publish only after desktop acceptance. Source manifests stay at 0.0.0-local; release tags supply the generated package, plugin and UI version. RC tags publish preview; stable tags publish release only from main history.
