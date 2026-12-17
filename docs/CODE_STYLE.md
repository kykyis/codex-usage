# Code style

Apply these conventions to production code, tests and scripts. Prefer clarity over brevity.

## Formatting

- Use two spaces, LF line endings, double quotes and semicolons in JavaScript and TypeScript.
- Use a 120-character print-width guideline, not a hard limit for literals, URLs or generated data.
- Put one statement per line. Expand nontrivial callbacks, branches and object literals.
- Separate imports, declarations and logically distinct operations with blank lines.
- Group imports by external/built-in and internal dependencies. Keep side-effect import order intact.
- Use braces for control-flow blocks. Avoid nested ternaries and compressed comma expressions.
- Keep CSS declarations readable and group related selectors and responsive rules.

## Design

- Name functions and variables by intent; avoid unexplained abbreviations and generic helpers.
- Give functions and modules a cohesive responsibility. Prefer early returns and explicit dependencies.
- Extract shared behavior when semantics genuinely match; avoid speculative abstraction and catch-all utility modules.
- Prefer pure functions for transformations. Encapsulate mutable state where useful.
- Use named constants for meaningful thresholds, limits and protocol values.
- Comments explain constraints, rationale and non-obvious invariants rather than restating code.
- Preserve layer boundaries, security rules, incremental processing and bounded caches.
- Keep public contracts stable unless an explicitly approved requirement change warrants adjustment.

## Tests

- Use descriptive scenario names and clear arrange, act and assert sections.
- Extract reusable fixtures without hiding important scenario data.
- Test observable behavior and meaningful invariants. Do not weaken existing regression checks.
- Keep test-specific compatibility workarounds out of production code.

## Enforcement

Formatting and lint tooling will be evaluated before mandatory enforcement. File length, function length and complexity are review signals, not reasons to split cohesive code mechanically. Generated assets and lockfiles follow their generators. Keep formatting-only changes separate from semantic refactoring.
