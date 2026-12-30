# Collector architecture

Production modules in src/collector:

| Module                      | Responsibility                                                                 |
| --------------------------- | ------------------------------------------------------------------------------ |
| session-discovery.mjs       | Allowlisted rollout traversal                                                  |
| session-reader.mjs          | Safe file handles, record boundaries, byte accounting and decompression        |
| session-parser.mjs          | Parser checkpoints, metadata, response records and context                     |
| response-reconciliation.mjs | Response deduplication results and model attribution                           |
| session-metadata.mjs        | Metadata extraction and duplicate stream reconciliation                        |
| state-metadata.mjs          | Optional read-only SQLite metadata                                             |
| incremental-collector.mjs   | Cache identity, append signatures, retries, scan coalescing and diagnostics    |
| usage-pipeline.mjs          | Metadata enrichment, graph reconciliation and normalized snapshot construction |

The collector imports compiled core parsing logic; the server owns scope/time queries and lifecycle. Core does not perform IO. See [collector behavior](LOCAL_COLLECTOR.md), [token parsing](TOKEN_PARSER.md) and [regression evidence](REGRESSION.md).

CI independently compiles baseline 75baf6cfb0a67ad92b45803415a186e67cedd314 and compares snapshots, query results and logical read counters.
