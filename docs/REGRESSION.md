# Regression and release verification

## Current gates

CI runs on main pushes and pull requests using Node 22. The Ubuntu `quality` job checks formatting, lint (zero warnings), TypeScript, scoped UI type checking, tests, build, package, isolated package smoke, independently compiled collector baseline comparison and collector/execution benchmarks. The `macos` job runs tests, package and isolated smoke checks. Both install locked dependencies with `npm ci --ignore-scripts`.

Regression suites cover token parsing and accounting, session graph and attribution, compressed and incremental rollouts, security, model catalog, MCP transport and runtime, lifecycle, polling, formatting, generated UI and architecture boundaries. Test presence does not establish that a particular revision passed.

## Desktop acceptance

Before publication, verify native Usage tab installation, thread switching, all scopes and periods, context visibility, model warnings, refresh and Sleep, saved preferences, loading/error states, debug commands and full reload. Check hover and pinned tooltip geometry, outside-click/Escape dismissal, scrolling, resizing, header/footer spacing and themes. Automated DOM fixtures do not establish actual desktop geometry or lifecycle behavior.

### Execution View acceptance after refactoring

Verify Grouped, Timeline and All modes; independent root and nested sorting; pagination in both directions; retention of loaded pages and expanded cards after refresh; navigation to unloaded turns and cells; incoming/outgoing references; agent switching; detail retry and chunk loading; raw copy; narrow layouts and status alignment. Compare with the accepted pre-refactor behavior. Record the tested source SHA, CI run, desktop results and any limitations before merge or release.

## Distribution rules

The Release workflow reuses CI, validates main ancestry and tag/version matching, builds and smoke-tests the package, and records source SHA and version. Stable vX.Y.Z tags publish to release only after checks; version must increase. Main pushes changing package.json or the release workflow and manual dispatch validate/package without publishing. Host acceptance remains an explicit human gate, not an automated workflow check.

## Historical 1.1.0 evidence

Baseline: 75baf6cfb0a67ad92b45803415a186e67cedd314, independently compiled. CI run 48653655362 passed 12 differential scenarios across 24 filter combinations (288 comparisons), including compressed rollouts, duplicate history, malformed records and truncation. Snapshots and logical read counters matched. Architecture and isolated package checks passed. Security tests passed in run 48653721041. Actual MCP response was rendered by the generated UI in run 48653425443.

### Small benchmark

100 sessions, 10,000 token records, separate Node processes, GC before/after each scan. Single run; warm median of three scans. Times in ms, memory in decimal MB.

| Metric      | Baseline | Current |
| ----------- | -------: | ------: |
| Cold        |   144.64 |  131.53 |
| Warm median |    15.58 |   14.21 |
| Append      |    11.47 |   12.72 |
| Reload      |   116.46 |  114.01 |
| Cold heap   |     8.61 |    8.64 |
| Cold RSS    |    90.88 |   83.62 |
| Reload heap |     8.65 |    8.68 |
| Reload RSS  |   110.34 |  104.33 |

No substantial degradation observed in this run. This is not a statistical performance guarantee or a host memory measurement. Medium/Large passed in run 48654117468. Version 1.1.0 published in run 48655498478 by explicit user approval. User subsequently confirmed primary desktop functions; debug and detailed lifecycle verification remain unverified.

### Extended benchmark

| Profile / metric      | Baseline | Current |
| --------------------- | -------: | ------: |
| Medium cold ms        |   832.96 |  797.55 |
| Medium warm median ms |    99.76 |   95.89 |
| Medium append ms      |    96.80 |   74.63 |
| Medium reload ms      |   765.33 |  691.16 |
| Large cold ms         |  4961.04 | 4846.28 |
| Large warm median ms  |   531.37 |  534.03 |
| Large append ms       |   504.65 |  487.25 |
| Large reload ms       |  4565.08 | 4658.36 |
| Large cold heap MB    |   290.94 |  290.95 |
| Large cold RSS MB     |   472.34 |  475.32 |
| Large reload heap MB  |   290.96 |  291.01 |
| Large reload RSS MB   |   921.94 |  879.20 |

Medium: 1,000 sessions, 100,000 records. Large: 5,000 sessions, 1,000,000 records. Deterministic counters and totals matched. Single run per profile, no statistical speedup claim. High RSS after reload is an existing limitation. These profiles use plain synthetic rollouts, not real desktop workloads.

### 1.1.1 UI polish

Source-only UI changes, no collector or accounting changes. Fake DOM tests cover labels, tooltip content and dismissal; actual browser geometry and desktop themes require manual acceptance.

## Execution regression

Run `node --expose-gc scripts/benchmark-execution.mjs 10000` for synthetic cold/append reader measurements. Reports logical read bytes, elapsed time, CPU microseconds and heap/RSS deltas; these are not peak memory or Desktop latency. Verify Usage with Execution closed, compressed sources, duplicate copies, agent isolation, Sleep, hidden panel and long detail pagination. Desktop acceptance remains manual.

## Execution RC2

CI 220 (49536602716) passed for 01a55043e79bb943c08231a8a8dd051ab07f3b50. Includes parser, reader, service, UI, syntax/diff tests and existing package checks. Desktop acceptance pending: newest-first and oldest-first pagination, live refresh while scrolled, agent navigation, raw copy, long/partial details, light/dark and narrow panel, Usage regression. Explicit diff rendering requires a saved diff field; no reconstructed patches.

## Final hardening comparison

Use immediate baseline `724b13926e448de1094c3379118f46408500390d` in a separate worktree, independently compiled with the locked compiler. Keep the historical collector comparison as a separate gate.

```bash
node scripts/compare-collector.mjs "$BASELINE" --refactor
node scripts/benchmark-collector.mjs "$BASELINE" 100 100 src/collector/incremental-collector.mjs
EXECUTION_BENCH_MODULE="$BASELINE/src/collector/execution-reader.mjs" node --expose-gc scripts/benchmark-execution.mjs 10000
EXECUTION_BENCH_MODULE="$BASELINE/src/server/execution-service.mjs" node --expose-gc scripts/benchmark-execution-service.mjs 10000 --turn
```

Run the execution commands again without the environment override for the candidate. Use identical Node versions and workloads, at least three independent repetitions, and alternate execution order where possible. Investigate median time or retained heap regressions above 10%; do not treat transient heap deltas as retained heap or a single noisy run as proof. Exact collector results and logical counters must match.

### Append reuse limitation

Collector and execution snapshot reuse assume append-only rollout histories. Boundary fingerprints sample the beginning and previous complete-record boundary rather than hashing the entire prefix. A simultaneous interior rewrite and append outside those samples may escape detection. This is a pre-existing performance tradeoff, not a full integrity guarantee. Full reload or reopening the panel rebuilds the relevant cached state.

### Repeated benchmark interpretation

Use the comparison runners for acceptance rather than individual single-process measurements:

```bash
node scripts/compare-collector-benchmarks.mjs "$BASELINE" 8 500 200
node scripts/compare-collector-benchmarks.mjs "$BASELINE" 6 5000 200
node scripts/compare-execution-benchmarks.mjs "$BASELINE" 8 50000
```

Collector supports 1–5000 sessions and 1–200 records per session. Execution comparison supports 100–50000 events in multiples of 100. Both comparison runners support 3–20 repetitions; prefer even counts for balanced execution order. Inspect the overall summary, raw samples and byOrder summaries together. Order stratification detects associations but does not establish their cause. Collector CPU microseconds cover the collection call, excluding explicit GC; elapsed scan duration and CPU time have different measurement boundaries. Heap and RSS are post-GC observations, not peak memory. Execution detail timing includes catalog discovery, source selection, snapshot validation and detail construction, not just text formatting. Investigate reproducible regressions before changing production behavior. Do not flush system caches or weaken filesystem validation to obtain favorable numbers.
