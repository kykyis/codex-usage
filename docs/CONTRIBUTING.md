# Contributing

Read the [code style](CODE_STYLE.md) and [development rules](../AGENTS.md) before making changes. Review the [architecture direction and extension guide](ARCHITECTURE.md) before introducing or extending components.

## Workflow

1. Create a feature, fix or refactor branch from main.
2. Install locked dependencies with `npm ci` (Node.js 22.15.0 or newer).
3. Make focused changes and add regression tests where appropriate.
4. Run the checks below before committing and pushing.
5. Open a pull request against main. Describe the changes, rationale, verification and known limitations.
6. Resolve review comments and wait for all required CI checks to pass.
7. Squash merge and delete the working branch.

Do not push directly to main or bypass failed checks. Keep formatting-only changes separate from behavioral changes.

## Local verification

```bash
npm run fix
npm run verify
```

Review the autofix diff before committing. Formatting and lint errors must be resolved; complexity, nesting and function-length warnings are diagnostic during the refactor. Report skipped checks and their reasons. CI checks the committed code without modifying it.

## Incremental JavaScript type checking

Run `npm run check:ui` to check the isolated UI pagination and request helpers under the strict TypeScript configuration. This pilot is diagnostic and does not emit files or replace the main `npm run check` command. Expand its scope only after verifying the contracts and diagnostics with the locked compiler version.

## Releases

Follow [regression checks](REGRESSION.md) and desktop acceptance before publishing. Release versions are supplied by tags; source manifests remain at `0.0.0-local`.
