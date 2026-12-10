# 1.1.0 regression evidence

Baseline: 75baf6cfb0a67ad92b45803415a186e67cedd314, independently compiled. CI run 48653655362 passed 12 differential scenarios across 24 filter combinations (288 comparisons), including compressed rollouts, duplicate history, malformed records and truncation. Snapshots and logical read counters matched. Architecture and isolated package checks passed. Security tests passed in run 48653721041. Actual MCP response was rendered by the generated UI in run 48653425443.

## Small benchmark

100 sessions, 10,000 token records, separate Node processes, GC before/after each scan. Single run; warm median of three scans. Times in ms, memory in decimal MB.

| Metric | Baseline | Current |
|---|---:|---:|
| Cold | 144.64 | 131.53 |
| Warm median | 15.58 | 14.21 |
| Append | 11.47 | 12.72 |
| Reload | 116.46 | 114.01 |
| Cold heap | 8.61 | 8.64 |
| Cold RSS | 90.88 | 83.62 |
| Reload heap | 8.65 | 8.68 |
| Reload RSS | 110.34 | 104.33 |

No substantial degradation observed in this run. This is not a statistical performance guarantee or a host memory measurement. Medium/Large passed in run 48654117468. Version 1.1.0 published in run 48655498478 by explicit user approval. User subsequently confirmed primary desktop functions; debug and detailed lifecycle verification remain unverified.

## Extended benchmark

| Profile / metric | Baseline | Current |
|---|---:|---:|
| Medium cold ms | 832.96 | 797.55 |
| Medium warm median ms | 99.76 | 95.89 |
| Medium append ms | 96.80 | 74.63 |
| Medium reload ms | 765.33 | 691.16 |
| Large cold ms | 4961.04 | 4846.28 |
| Large warm median ms | 531.37 | 534.03 |
| Large append ms | 504.65 | 487.25 |
| Large reload ms | 4565.08 | 4658.36 |
| Large cold heap MB | 290.94 | 290.95 |
| Large cold RSS MB | 472.34 | 475.32 |
| Large reload heap MB | 290.96 | 291.01 |
| Large reload RSS MB | 921.94 | 879.20 |

Medium: 1,000 sessions, 100,000 records. Large: 5,000 sessions, 1,000,000 records. Deterministic counters and totals matched. Single run per profile, no statistical speedup claim. High RSS after reload is an existing limitation. These profiles use plain synthetic rollouts, not real desktop workloads.

## 1.1.1 UI polish

Source-only UI changes, no collector or accounting changes. Fake DOM tests cover labels, tooltip content and dismissal; actual browser geometry and desktop themes require manual acceptance.
