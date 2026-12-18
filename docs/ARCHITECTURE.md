# Architecture direction

Status: target architecture under active refactoring. This document describes the intended design and extension rules, not a claim that every boundary or type already exists. Concrete names and module placement may evolve. Current implementation details are documented in [Collector](COLLECTOR_ARCHITECTURE.md), [Server](SERVER_ARCHITECTURE.md) and [UI](UI_ARCHITECTURE.md).

## Design goals

Maintain a local-first, dependency-light application with explicit contracts, cohesive components, predictable state ownership and independently testable policies. Prefer composition, strict TypeScript and small public APIs. Introduce abstractions only when they represent real responsibilities or extension points.

## Components and contracts

| Component            | Responsibility                                                               | Intended contract                                              |
| -------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Storage adapters     | Safe discovery, bounded reads, decompression and optional SQLite metadata    | Raw records and source metadata                                |
| Collector            | Normalize records, reconcile duplicates and maintain incremental checkpoints | Session metadata, execution events and normalized read results |
| Domain / Core        | Identity, invariants, lifecycle, attribution and aggregation policies        | Domain entities, value objects and pure operations             |
| Application / Server | Authorization, source selection, cache lifecycle, queries and projections    | Typed requests and application results                         |
| MCP transport        | Validate external input, dispatch requests and serialize responses           | Version-compatible request and response DTOs                   |
| UI                   | Own view state, navigation, polling and rendering                            | Validated response DTOs and presentation state                 |

Data flows from storage through normalization, domain policies and application queries to transport DTOs and UI state. This is not the import direction. Core policies must not depend on filesystem, transport or DOM; UI must not import server or collector internals. Shared contracts must be environment-neutral. The composition root wires concrete dependencies. Existing architecture tests enforce current layer boundaries and cycle freedom; update them deliberately when approved boundaries evolve.

## Domain model and ownership

Candidate contracts include SessionMetadata, ExecutionEvent, TurnLifecycle, ExecutionReference, ExecutionReadResult, ExecutionRevision, ExecutionProjection, UsageSnapshot and PageCursor. Use discriminated unions for variants, readonly data where ownership permits, and validated value objects where invariants warrant them. Classes are optional, not a requirement.

Separate normalized history from source revision metadata and derived view caches. One owner controls each cache and its invalidation. Reuse immutable event objects rather than copying entire histories. Keep unknown, missing, invalid and zero distinct. Do not infer identity or ownership without evidence.

Transport DTOs must expose only intended fields, preserve optional/null semantics and avoid leaking internal storage or cache state. UI owns presentation preferences and request lifecycle, not domain truth. Preserve generation/lineage checks, loaded pages, independent ordering and stale-response rejection.

## Extending the application

| Change                   | Intended extension path                                                                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| New record or event kind | Add normalization and a typed event variant; define invariants and redaction; update classification, DTO mapping and presentation only where needed.               |
| New tool/provider        | Extend the shared tool catalog and relevant parsing/presentation policy; preserve unknown-tool fallback and technical identity.                                    |
| New execution projection | Implement a projection over normalized history with explicit parent/reference semantics; integrate application query and UI mode without changing storage readers. |
| New usage metric         | Define units and missing-value semantics in Core; extend aggregation, response contract and presentation with reconciliation tests.                                |
| New storage format       | Add a bounded, safe reader behind the collector boundary; preserve normalized contracts and incremental/reconciliation semantics.                                  |
| New UI behavior          | Extend the owning state/controller or renderer; keep transport and DOM concerns separate from pure policies.                                                       |

Prefer exhaustive dispatch for closed variants. Consider registries or interfaces when independently replaceable implementations or recurring extension needs justify them. Do not add a generic plugin framework, service locator or inheritance hierarchy merely to anticipate hypothetical features.

For each extension, identify the owning component and contract first. Add boundary and regression tests, verify compatibility and update the relevant architecture documentation. Cross-layer changes should be explicit and justified; do not silently expand wire contracts.

## Type safety and migration

The target is strict TypeScript across production code, with environment-specific Node and browser configurations and shared portable types. Migrate incrementally, preserving runtime entrypoints, emitted module resolution, self-contained UI, package contents and MCP compatibility. Do not use blanket any, unchecked assertions or lint suppressions to make checks pass. Validate untrusted data at runtime; static types alone are insufficient.

## Quality and compatibility

Preserve local-only access, redaction, bounded reads/caches, exact accounting and authorization. Keep public behavior and accepted appearance unless an intentional change is approved. Run local fix/verify, architecture and contract tests, package smoke, benchmarks and desktop acceptance as applicable. The final target is zero ESLint errors and warnings without metric-driven fragmentation. See [Contributing](CONTRIBUTING.md), [Code style](CODE_STYLE.md), [Security](SECURITY.md) and [Regression](REGRESSION.md).
