# Codex Usage — development rules

## Source of truth
Read the agreed requirements and UI/data/security specs in https://github.com/kykyis/codex-usage-analytics before implementing functionality. If a detail is unsupported by the actual Codex API, document the blocker instead of faking support.

## Engineering
- Small, focused functions; no speculative interfaces or framework-like abstractions.
- TypeScript strict. Prefer built-in Node and browser APIs. No React, Recharts, Tailwind, lodash, date libraries or runtime state frameworks.
- Any new dependency must have a concrete justification and be listed in README; commit the lockfile.
- SVG/CSS charts. No CDN, remote fonts, analytics or telemetry.
- Separate UI formatting from aggregation and from IO.
- Incrementally read only changed files; bound caches; stop polling when UI is not active if host supports lifecycle events.
- Use timestamped usage events, prevent double counting cached/reasoning and parent-child agents.
- Never treat missing data as zero.
- UI text in English.

## Security
- Read only explicitly documented Codex paths. No credentials, auth.json or arbitrary supplied paths.
- Do not modify Codex files, transmit conversation content, persist prompt/response/tool body or log secrets.
- Validate MCP arguments. Treat filesystem metadata as untrusted text.
- Update README Security & Privacy and docs/SECURITY.md with every new read path, file write, subprocess, interface or network behavior.

## Gates
Run npm run check, npm test and npm run build on every completed change. Add focused node:test cases for parsing, aggregation and validation. If unable to run gates, report that explicitly. Prefer minimal diffs. CI enforces import direction and cycles, compares independently compiled baseline snapshots and read counters, and runs isolated package smoke checks. Keep release evidence in docs/REGRESSION.md. Never tag a release before explicit host acceptance.

## Historical milestones
0. Bootstrap (historical).
1. Verify native thread entrypoint and current-thread integration using official host SDK. Do not patch Electron/app.asar or use private HTTP APIs.
2. Implement Compact telemetry UI with mock data.
3. Add local read-only collector and tested aggregation.
4. Wire live data, model catalog and package for installation.

Never claim that milestone 1 works until verified in Codex Desktop.

## Distribution
Install through Git-backed marketplace from prebuilt release artifacts, without npm or local build for end users. See analytics docs/DISTRIBUTION.md. The historical probe is retired. Test the production MCP entrypoint and isolated release package. Keep collector, core, server and UI dependencies directional.

## Versioning
Use 0.x.0 for functional development milestones, 0.x.y for fixes, and 1.0.0 for the first complete working release. Do not rename published versions. Synchronize package, lockfile and plugin manifest when publishing a release.
