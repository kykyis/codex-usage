# Collector architecture

Discovery owns allowlisted traversal. Reader owns safe file handles, complete record boundaries, byte accounting and decompression. Parser owns checkpoint state and record normalization; response reconciliation is a pure event operation. Incremental collector owns cache identity, signatures, retry, coalescing and diagnostics. Pipeline owns metadata enrichment, parent edges and snapshot construction.

Checkpoint collections retain their existing mutation semantics. Compressed streams emit no events before successful decompression. The boundary signature limitation for middle rewrites with append remains unchanged. Consumers import collector modules directly.

Baseline: 75baf6cfb0a67ad92b45803415a186e67cedd314. CI independently compiles baseline core and compares snapshots, query results and read counters. See docs/REGRESSION.md for measurements and remaining acceptance gates.
