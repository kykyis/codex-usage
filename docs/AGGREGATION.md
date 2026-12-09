# Aggregation — 0.7.0 development milestone

One pass over normalized, already deduplicated usage events. Scope is supplied by the session index. Time windows use epoch milliseconds and half-open [start,end) boundaries; the caller supplies rolling period boundaries. Default 24 equal-width buckets, configurable from 1 to 120. Totals, chart and both breakdowns use the same event set. Missing role/model becomes Unknown; empty cache denominator and zero-total shares are null. Empty totals describe the supplied events, not proof of complete coverage. Source coverage, context window, period persistence and live IO remain outside this module.

Version policy: 0.x.0 functional milestones, 0.x.y fixes, 1.0.0 first complete working release. Existing published versions are not renamed.
