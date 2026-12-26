import { renderEventDetail } from "./execution-event-detail.mjs";
import { createEventRenderer } from "./execution-event-renderer.mjs";
import { createChildOrder } from "./execution-order.mjs";
import { createRootRenderer, updateRootPagination } from "./execution-root-renderer.mjs";
import { createExecutionNavigation } from "./execution-navigation.mjs";
import { createExecutionTarget } from "./execution-target.mjs";
import {
  sameEvents,
  mergeRootPage,
  executionRequest,
  orderedEvents,
  stalledCursor,
  createRequestQueue,
  rootRenderStrategy,
  createPageRestoration,
  createJumpState,
  createDetailState,
  createChildPageState,
  createRootPageRequest
} from "./execution-pages.mjs";
import { renderTerminalSessions, revealExecutionTarget } from "./execution-display.mjs";
import { $ } from "./dom.mjs";
import {
  savedExecutionMode,
  savedExecutionOrder,
  captureScrollAnchor,
  renderAgentOptions,
  bindExecutionControls
} from "./execution-controls.mjs";

export function createExecutionView(
  refresh,
  setStatus = (message) => {
    $("executionStatus").textContent = message;
  }
) {
  let mode = savedExecutionMode();
  let grouped = mode !== "timeline";
  const childState = createChildPageState();
  const { pages: childPages } = childState;
  const childOrders = new Map();

  const { childNewest, setChildNewest } = createChildOrder(childOrders);
  const restoration = createPageRestoration();
  const rootRequest = createRootPageRequest();

  let newestFirst = savedExecutionOrder();

  let agentId, revision = 0;
  const history = createExecutionHistory();
  const requests = createRequestQueue();
  const diagnostics = createTerminalDiagnostics();
  const jump = createJumpState();

  function jumpTo(target, cell = false) {
    jump.start(target, cell);
    $("executionFilter").value = "all";
    requests.prioritize({ kind: "events", targetId: target });
    refresh();
  }
  const navigation = createExecutionNavigation(jumpTo);
  let agents = [];
  const blockPreferences = new Map();
  const renderedDetails = new Map();

  function selectAgent(id) {
    agentId = id;
    $("executionAgent").value = id;
    reset();
    requests.prioritize({ kind: "events" });
    refresh();
  }
  const detailState = createDetailState();
  const expanded = new Set();
  const { details, failed } = detailState;
  const { restoreExpanded, requestDetail, loadDetail, loadChildren } = createExecutionLoads({
    expanded,
    childPages,
    childState,
    detailState,
    requests,
    refresh
  });
  const { receiveTarget, receiveUnavailableTarget } = createExecutionTarget({
    jump,
    requests,
    expanded,
    getPage: (parent) => (parent ? childPages.get(parent) : { events: history.rows, before: history.before }),
    refresh,
    render,
    revealExecutionTarget,
    loadDetail,
    setStatus,
    clearPendingRequests
  });

  const { clearDetails, reset } = createExecutionReset({
    childOrders,
    childState,
    clearHistory: history.clear,
    diagnostics,
    detailState,
    blockPreferences,
    renderedDetails,
    expanded,
    jump,
    rootRequest,
    restoration,
    requests,
    advanceRevision: () => {
      revision++;
    },
    render
  });
  const rendering = createExecutionRendering({
    getState: () => ({ rows: history.rows, before: history.before, newestFirst, mode, agents }),
    diagnostics, navigation, jumpTo, childNewest, setChildNewest, details, renderedDetails,
    failed, blockPreferences, selectAgent, requestDetail, expanded, childPages, loadChildren, loadDetail
  });

  function render() {
    rendering.render();
  }

  bindExecutionViewControls({
    setMode: (value) => {
      mode = value;
      grouped = mode !== "timeline";
    },
    setOrder: (value) => {
      newestFirst = value;
    },
    getBefore: () => history.before,
    reset,
    requests,
    refresh,
    navigation,
    rendering,
    render,
    rootRequest,
    selectAgent
  });

  function clearPendingRequests() {
    requests.clearQueued();
    childState.clearPending();
    detailState.clearPending();
  }

  const { receiveUnavailable, receiveChildPage } = createExecutionPageReceiver({
    getState: () => ({ grouped, generation: history.generation }),
    receiveUnavailableTarget, setStatus, reset, clearPendingRequests, requests, refresh,
    detailState, rendering, render, childState, restoration, loadChildren, restoreExpanded, jump
  });

  const receiveRootPage = createRootHistoryReceiver({
    getState: () => ({ grouped, ...history.snapshot() }),
    setState: history.update,
    restoration, childPages, expanded, childState, requests, rendering,
    render, clearDetails, detailState, diagnostics, refresh, restoreExpanded, jump
  });

  const { receiveEvents, receiveAgents, receiveDetail } = createExecutionDispatch({
    receiveTarget,
    receiveChildPage,
    receiveRootPage,
    diagnostics,
    setAgents: (value) => {
      agents = value;
    },
    setAgentId: (value) => {
      agentId = value;
    },
    requests,
    refresh,
    detailState,
    rendering,
    render,
    expanded
  });

  const responses = createExecutionResponseGuard({
    getGeneration: () => history.generation,
    jump,
    requests,
    rootRequest,
    detailState,
    childState,
    setStatus,
    refresh
  });

  return createExecutionLifecycle({
    reset,
    requests,
    clearAgents: () => {
      agentId = undefined;
      agents = [];
    },
    getSnapshot: () => ({ revision, jumpSerial: jump.serial, agentId, grouped, mode, generation: history.generation }),
    responses,
    receiveUnavailable,
    receiveAgents,
    receiveEvents,
    receiveDetail,
    setStatus
  });
}

function createTerminalDiagnostics() {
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

function createExecutionLoads({ expanded, childPages, childState, detailState, requests, refresh }) {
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

function createExecutionRendering({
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

function createExecutionResponseGuard({ getGeneration, jump, requests, rootRequest, detailState, childState, setStatus, refresh }) {
  function rejectStalledCursor(req, data) {
    if (!stalledCursor(req.kind, req.args.before, data.nextBefore)) {
      return false;
    }

    if (req.locateTarget === jump.target) {
      jump.clear();
    }

    setStatus("History cursor did not advance", "error");

    if (requests.hasPending()) {
      refresh();
    }

    return true;
  }

  function acceptResponse(req) {
    if (req.args.generation && req.args.generation !== getGeneration()) {
      return false;
    }

    if (!req.args.parentId) {
      rootRequest.complete(req.args.before);
    }

    if (req.kind === "detail") {
      detailState.complete(req.args.eventId);
    }

    if (req.args.parentId && !req.args.targetId) {
      childState.complete(req.args.parentId);
    }

    return true;
  }

  return { acceptResponse, rejectStalledCursor };
}

function createRootHistoryReceiver({
  getState, setState, restoration, childPages, expanded, childState, requests, rendering,
  render, clearDetails, detailState, diagnostics, refresh, restoreExpanded, jump
}) {
  function restoreGenerationPages(data) {
    const { grouped, generation, sourceLineage, rows } = getState();
    if (grouped && generation !== data.generation) {
      if (sourceLineage && sourceLineage === data.sourceLineage) {
        restoration.remember(rows.length, childPages);
      } else {
        restoration.clear();

        if (sourceLineage) {
          expanded.clear();
        }
      }

      childState.clear();
      setState({ sourceLineage: data.sourceLineage });
    }
  }

  function scheduleRootRestoration() {
    const { grouped, before, rows } = getState();
    if (restoration.needsRoot(grouped, before, rows.length)) {
      requests.prioritize({ kind: "events", before });
    }
  }

  function renderRootUpdate(strategy, previousIds, previousRows) {
    const { rows } = getState();
    if (strategy === "append") {
      rendering.appendRootPage(rows.filter((event) => !previousIds.has(event.id)));
    } else if (strategy === "reconcile") {
      rendering.reconcileRoot(previousRows);
    } else {
      render();
    }
  }

  function skipRootUpdate(req, data, diagnosticsChanged) {
    const { generation, lineage, grouped, rows } = getState();
    if (generation !== data.generation && (!lineage || lineage !== data.lineage)) {
      clearDetails();

      if (!grouped) {
        expanded.clear();
      }

      detailState.clearPending();
      requests.clearQueued();
    } else if (
      !req.locateTarget &&
      generation === data.generation &&
      req.args.before == null &&
      rows.length &&
      sameEvents(data.events, rows) &&
      !diagnostics.hasSessions &&
      !diagnosticsChanged
    ) {
      if (requests.hasPending()) {
        refresh();
      }

      return true;
    }

    return false;
  }

  function receiveRootPage(req, data, diagnosticsChanged) {
    restoreGenerationPages(data);

    if (skipRootUpdate(req, data, diagnosticsChanged)) {
      return;
    }

    const { generation, lineage, rows } = getState();
    const sameLineage = lineage && lineage === data.lineage;
    const previousRows = rows;
    const strategy = rootRenderStrategy({
      sameLineage: !!sameLineage,
      sameGeneration: generation === data.generation,
      before: req.args.before,
      locating: !!req.locateTarget,
      hasTerminalDiagnostics:
        diagnosticsChanged || diagnostics.hasDiagnostics,
      canAppend: !!rendering.appendRootPage,
      canReconcile: !!rendering.reconcileRoot
    });
    const previousIds = strategy === "append" ? new Set(rows.map((event) => event.id)) : null;

    setState({
      generation: data.generation,
      lineage: data.lineage,
      ...mergeRootPage(rows, data, req.args.before, sameLineage)
    });

    scheduleRootRestoration();

    renderRootUpdate(strategy, previousIds, previousRows);

    restoreExpanded(getState().rows);

    if (req.jumpSerial === jump.serial && req.locateTarget === jump.target && jump.target) {
      requests.prioritize({ kind: "events", targetId: jump.target });
    }

    if (requests.hasPending()) {
      refresh();
    }

    return;
  }

  return receiveRootPage;
}

function createExecutionPageReceiver({
  getState, receiveUnavailableTarget, setStatus, reset, clearPendingRequests, requests, refresh,
  detailState, rendering, render, childState, restoration, loadChildren, restoreExpanded, jump
}) {
  function receiveUnavailable(req, data) {
    if (req.args.targetId || req.locateTarget) {
      return receiveUnavailableTarget(req, data);
    }

    setStatus(data?.stale ? "History changed · refresh" : "Execution unavailable", "error");

    if (data?.stale) {
      if (!getState().grouped) {
        reset();
      } else {
        clearPendingRequests();
      }

      requests.prioritize({ kind: "events" });
      refresh();
    } else if (req.kind === "detail") {
      detailState.fail(req.args.eventId, req.args.offset ?? 0);
      const update = rendering.detailRenderers.get(req.args.eventId);

      if (update) {
        update();
      } else {
        render();
      }

      if (requests.hasQueued()) {
        refresh();
      }
    } else if (requests.hasPending()) {
      refresh();
    }

    return;
  }

  function receiveChildPage(req, data) {
    if (data.generation !== getState().generation) {
      return;
    }

    const page = childState.accept(req.args.parentId, req.args.before, data);

    if (restoration.needsChild(req.args.parentId, page.before, page.events.length)) {
      loadChildren(req.args.parentId, page.before);
    }

    const update = rendering.childRenderers.get(req.args.parentId);

    if (update) {
      update();
    } else {
      render();
    }

    restoreExpanded(page.events);

    if (req.jumpSerial === jump.serial && req.locateTarget && req.locateTarget === jump.target) {
      requests.prioritize({ kind: "events", parentId: req.args.parentId, targetId: jump.target });
      refresh();

      return;
    }

    if (requests.hasQueued()) {
      refresh();
    }

    return;
  }

  return { receiveUnavailable, receiveChildPage };
}

function bindExecutionViewControls({ setMode, setOrder, getBefore, reset, requests, refresh, navigation, rendering, render, rootRequest, selectAgent }) {
  function changeMode() {
    const mode = $("executionMode").value;
    setMode(mode);

    try {
      localStorage.setItem("codexUsage.executionMode", mode);
    } catch {}

    reset();
    requests.prioritize({ kind: "events" });
    refresh();
  }

  function closeOutsideMenu(event) {
    if (!event.target?.closest?.(".execution-reference-menu")) {
      navigation.close();
    }
  }

  function changeOrder() {
    const newestFirst = $("executionOrder").value === "newest";
    setOrder(newestFirst);

    try {
      localStorage.setItem("codexUsage.executionOrder", newestFirst ? "newest" : "oldest");
    } catch {}

    if (rendering.reorderRoot) {
      rendering.reorderRoot();
    } else {
      render();
    }
  }

  function loadOlder() {
    const before = getBefore();
    if (!rootRequest.begin(before)) {
      return;
    }

    requests.prioritize({ kind: "events", before });
    refresh();
  }

  function refreshHistory() {
    requests.prioritize({ kind: "events" });
    refresh();
  }

  bindExecutionControls({ changeMode, closeOutsideMenu, render, selectAgent, changeOrder, loadOlder, refreshHistory });

}

function createExecutionDispatch({
  receiveTarget, receiveChildPage, receiveRootPage, diagnostics, setAgents, setAgentId,
  requests, refresh, detailState, rendering, render, expanded
}) {
  function receiveEvents(req, data) {
    if (req.args.targetId) {
      return receiveTarget(req, data);
    }

    if (req.args.parentId) {
      return receiveChildPage(req, data);
    }

    const diagnosticsChanged = diagnostics.update(data);

    return receiveRootPage(req, data, diagnosticsChanged);
  }

  function receiveAgents(data) {
    setAgents(data.agents);
    renderAgentOptions(data.agents);

    setAgentId(data.agents[0]?.id);
    requests.prioritize({ kind: "events" });
    refresh();

    return;
  }

  function receiveDetail(req, data) {
    const event = data.event;

    detailState.accept(req.args.offset, data);
    const update = rendering.detailRenderers.get(event.id);

    if (!update) {
      render();
    } else if (expanded.has(event.id) || expanded.has("script:" + event.id)) {
      update();
    }

    if (requests.hasQueued()) {
      refresh();
    }
  }

  return { receiveEvents, receiveAgents, receiveDetail };
}

function createExecutionLifecycle({
  reset, requests, clearAgents, getSnapshot, responses, receiveUnavailable,
  receiveAgents, receiveEvents, receiveDetail, setStatus
}) {
  return {
    activate() {
      reset();
      requests.prioritize({ kind: "agents" });
    },
    deactivate() {
      reset();
      clearAgents();
      $("executionAgent").replaceChildren();
    },
    snapshot() {
      const next = requests.take();

      return executionRequest(next, getSnapshot());
    },
    receive(req, message) {
      if (req.revision !== getSnapshot().revision) {
        return;
      }

      if (!responses.acceptResponse(req)) {
        return;
      }

      const data = message.result?.structuredContent;

      if (!data?.available) {
        return receiveUnavailable(req, data);
      }

      if (responses.rejectStalledCursor(req, data)) {
        return;
      }

      setStatus(data.gaps ? "Partial history" : "Local history");

      if (req.kind === "agents") {
        return receiveAgents(data);
      }

      if (req.kind === "events") {
        return receiveEvents(req, data);
      }

      return receiveDetail(req, data);
    }
  };
}

function createExecutionReset({
  childOrders, childState, clearHistory, diagnostics, detailState, blockPreferences,
  renderedDetails, expanded, jump, rootRequest, restoration, requests, advanceRevision, render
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

function createExecutionHistory() {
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
