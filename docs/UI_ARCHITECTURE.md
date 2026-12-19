# UI architecture

Browser sources live in src/ui. app.mjs owns host messaging and orchestration; polling.mjs owns request scheduling; usage-state.mjs owns dashboard state; renderer.mjs, dom.mjs and chart.mjs handle rendering and tooltips; format.mjs formats counts; preferences.mjs stores settings locally.

Shared configuration defines Session/Project/Global, eight rolling periods (1 hour, 3 hours, 12 hours, 24 hours, 7 days, 30 days, 1 year, All time), and refresh options 5s, 30s, 1m, 5m, 15m, Sleep. Defaults are Session, 12 hours, 30s.

Only one stats request is outstanding; explicit refreshes coalesce. Polling stops when hidden, suspended or in Sleep. Initial connection and explicit filter/debug refresh still work in Sleep. A 30-second watchdog stops automatic requests until the outstanding response arrives; it does not cancel server work. Reopen the panel if necessary. Host lifecycle notifications are not guaranteed.

Same-filter refresh retains the previous snapshot; filter changes clear it and reject stale responses by revision. Unavailable data clears the dashboard. Errors label retained data as previous and hide model warnings. Zero totals mean no recorded usage, not complete coverage.

Charts use SVG and exact tooltip counts; compact labels use K/M/B/T. Pinned tooltips retain chart selection across refresh, with dismissal and viewport handling.

npm run build compiles core TypeScript and generates self-contained dist/ui/index.html. The package ships generated HTML, compiled core, server, collector and shared modules, not browser source modules. No external runtime assets or npm dependencies.

Generated UI tests use controlled DOM/host fixtures. Real geometry, themes and lifecycle require desktop acceptance.

## Execution

Usage remains the default tab. Execution shares the single polling coordinator and reads only the selected host thread or related agent. Events are paged in chronological order by the service; the UI reverses them by default and persists the sort preference. Minute grouping uses local time. No inferred nested call tree. Details are fetched on expansion in chunks, split by explicit offsets, rendered as text and reused across unchanged refreshes. Raw copy preserves saved content; simple script layout and JSON formatting are display-only. Real scroll anchoring, clipboard and narrow-panel layout require Desktop acceptance.

### Execution module boundaries

- `execution-view.mjs`: controller, request queue, revision and generation handling, expansion state.
- `execution-pages.mjs`: page merging, ordering and request construction.
- `execution-order.mjs`: nested ordering preferences.
- `execution-navigation.mjs`: reference menus and navigation callbacks.
- `execution-root-renderer.mjs`, `execution-child-renderer.mjs`: root and nested DOM reconciliation.
- `execution-filter.mjs`: event visibility policy.
- `execution-event-renderer.mjs`, `execution-card.mjs`: disclosure and card construction; detail rendering is delegated through a callback.
- `execution-event-detail.mjs`: detail rendering and agent links; requests are delegated to the controller.
- `execution-format.mjs`, `execution-syntax.mjs`, `execution-code.mjs`: presentation, syntax processing and code blocks.
- `execution-display.mjs`: diagnostics, terminal sessions and navigation reveal.

The bundler explicitly lists browser modules. New imports must be included in that list. The build rejects unbundled imports and missing template placeholders before writing generated HTML. Root and nested ordering are independent; raw source remains the copy payload.
