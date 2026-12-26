import { renderTerminalSessions } from "./execution-display.mjs";
import { renderEventDetail } from "./execution-event-detail.mjs";
import { createEventRenderer } from "./execution-event-renderer.mjs";
import { createRootRenderer, updateRootPagination } from "./execution-root-renderer.mjs";
import { orderedEvents } from "./execution-pages.mjs";
import { captureScrollAnchor } from "./execution-controls.mjs";
import { $ } from "./dom.mjs";

export function createTerminalDiagnostics() {
  let sessions = [],
    omitted = null,
    unavailable = null;

  return {
    get hasSessions() {
      return sessions.length > 0;
    },
    get hasDiagnostics() {
      return sessions.length > 0 || omitted != null || unavailable != null;
    },
    clear() {
      sessions = [];
      omitted = null;
      unavailable = null;
    },
    update(data) {
      const nextSessions = data.observedSessions ?? [];
      const nextOmitted = data.terminalOmitted ?? null;
      const nextUnavailable = data.terminalPollingUnavailable ?? null;
      const changed =
        JSON.stringify(sessions) !== JSON.stringify(nextSessions) ||
        omitted !== nextOmitted ||
        unavailable !== nextUnavailable;

      sessions = nextSessions;
      omitted = nextOmitted;
      unavailable = nextUnavailable;

      return changed;
    },
    render(list) {
      renderTerminalSessions(list, sessions, omitted, unavailable);
    }
  };
}

export function createExecutionRendering({
  getState, diagnostics, navigation, jumpTo, childNewest, setChildNewest, details, renderedDetails,
  failed, blockPreferences, selectAgent, requestDetail, expanded, childPages, loadChildren, loadDetail
}) {
  const detailRenderers = new Map();
  const childRenderers = new Map();
  const childReorders = new Map();
  let appendRootPage, reorderRoot, reconcileRoot;

  function render() {
    const { rows, before, newestFirst, mode } = getState();
    detailRenderers.clear();
    childRenderers.clear();
    childReorders.clear();
    const list = $("executionRows");
    const scrollTop = list.scrollTop;
    const restoreAnchor = captureScrollAnchor(list);

    navigation.close();
    list.replaceChildren();

    diagnostics.render(list);

    const renderEvent = createEventRenderer({
      navigation,
      jumpTo,
      childNewest,
      setChildNewest,
      childReorders,
      detailRenderers,
      renderDetail: (event, row) =>
        renderEventDetail(event, row, {
          details,
          renderedDetails,
          failed,
          blockPreferences,
          agents: getState().agents,
          selectAgent,
          requestDetail
        }),
      expanded,
      childPages,
      loadChildren,
      childRenderers,
      loadDetail
    });

    for (const event of orderedEvents(rows, newestFirst)) {
      renderEvent(event, list);
    }

    ({ appendRootPage, reconcileRoot, reorderRoot } = createRootRenderer(list, renderEvent, () => ({
      rows: getState().rows,
      newestFirst: getState().newestFirst,
      before: getState().before
    })));
    $("executionMode").value = mode;
    list.scrollTop = scrollTop;
    updateRootPagination(before, newestFirst);
    $("executionOrder").value = newestFirst ? "newest" : "oldest";

    restoreAnchor();
  }

  return {
    render,
    detailRenderers,
    childRenderers,
    get appendRootPage() {
      return appendRootPage;
    },
    get reconcileRoot() {
      return reconcileRoot;
    },
    get reorderRoot() {
      return reorderRoot;
    }
  };
}
