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

No substantial degradation observed in this run. This is not a statistical performance guarantee or a host memory measurement. Medium/Large results pending. Actual desktop lifecycle, visual equivalence and installation acceptance remain manual gates. No tag or publication authorized.
