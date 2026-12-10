# Collector architecture

Discovery owns allowlisted traversal. Reader owns safe file handles, complete record boundaries, byte accounting and decompression. Parser owns checkpoint state and record normalization; response reconciliation is a pure event operation. Incremental collector owns cache identity, signatures, retry, coalescing and diagnostics. Pipeline owns metadata enrichment, parent edges and snapshot construction.

Checkpoint collections retain their existing mutation semantics. Compressed streams emit no events before successful decompression. The boundary signature limitation for middle rewrites with append remains unchanged. Compatibility re-exports remain in src/server.

Baseline: 855ffdbc6f3743e4aa26c9934b155dfa94954f51. Existing regression tests are retained, with isolated parser and reconciliation tests added. Comparative cold/warm timing and full baseline differential measurement remain release acceptance work; green CI alone is not evidence of performance equivalence.
