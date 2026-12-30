export function createExecutionHistory() {
  let state = { rows: [], before: undefined, generation: undefined, lineage: undefined, sourceLineage: undefined };

  return {
    get rows() {
      return state.rows;
    },
    get before() {
      return state.before;
    },
    get generation() {
      return state.generation;
    },
    snapshot() {
      return { ...state };
    },
    update(next) {
      state = { ...state, ...next };
    },
    clear() {
      state = { rows: [], before: undefined, generation: undefined, lineage: undefined, sourceLineage: undefined };
    }
  };
}

export function createExecutionReset({
  childOrders,
  childState,
  clearHistory,
  diagnostics,
  detailState,
  blockPreferences,
  renderedDetails,
  expanded,
  jump,
  rootRequest,
  restoration,
  requests,
  advanceRevision,
  render
}) {
  function clearDetails() {
    detailState.clearCache();
    blockPreferences.clear();
    renderedDetails.clear();
  }

  function reset() {
    childOrders.clear();
    childState.clear();
    clearHistory();
    diagnostics.clear();
    clearDetails();
    expanded.clear();
    detailState.clearPending();
    jump.invalidate();
    rootRequest.clear();
    restoration.clear();
    requests.clearQueued();
    requests.clearPriority();
    advanceRevision();
    render();
  }

  return { clearDetails, reset };
}

export function createExecutionLoads({ expanded, childPages, childState, detailState, requests, refresh }) {
  function restoreExpanded(events) {
    for (const event of events) {
      if (!expanded.has(event.id)) {
        continue;
      }

      if (event.group?.childCount && !childPages.has(event.id)) {
        loadChildren(event.id);
      }

      if (event.kind !== "turn" && (!event.group || expanded.has("script:" + event.id))) {
        loadDetail(event.id);
      }
    }
  }
  function requestDetail(id, offset) {
    if (!detailState.begin(id)) {
      return;
    }

    requests.enqueue({ kind: "detail", eventId: id, offset });
    refresh();
  }

  function loadDetail(id) {
    if (!detailState.needsLoad(id)) {
      return;
    }

    requestDetail(id, 0);
  }
  function loadChildren(id, before) {
    if (!childState.begin(id)) {
      return;
    }

    requests.enqueue({ kind: "events", parentId: id, before });
    refresh();
  }

  return { restoreExpanded, requestDetail, loadDetail, loadChildren };
}

export function createTerminalDiagnosticsState(renderTerminalSessions) {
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
