import { createChildOrder } from "./execution-order.mjs";
import { createExecutionNavigation } from "./execution-navigation.mjs";
import { createExecutionTarget } from "./execution-target.mjs";
import {
  createRequestQueue,
  createPageRestoration,
  createJumpState,
  createDetailState,
  createChildPageState,
  createRootPageRequest
} from "./execution-pages.mjs";
import { revealExecutionTarget } from "./execution-display.mjs";
import { $ } from "./dom.mjs";
import { savedExecutionMode, savedExecutionOrder } from "./execution-controls.mjs";

import { createExecutionHistory, createExecutionReset, createExecutionLoads } from "./execution-view-state.mjs";
import { createTerminalDiagnostics, createExecutionRendering } from "./execution-view-rendering.mjs";
import {
  createExecutionResponseGuard,
  createRootHistoryReceiver,
  createExecutionPageReceiver,
  createExecutionDispatch,
  createExecutionLifecycle
} from "./execution-view-responses.mjs";
import { bindExecutionViewControls } from "./execution-view-controls.mjs";

export function createExecutionView(
  refresh,
  setStatus = (message) => {
    $("executionStatus").textContent = message;
  }
) {
  const view = createViewState();
  const historyState = createExecutionHistoryState();
  const { childState, requests, history, jump, rootRequest } = historyState;

  const jumpTo = createJumpAction(jump, requests, refresh);
  const navigation = createExecutionNavigation(jumpTo);
  const selectAgent = createAgentSelection(view, requests, refresh, () => reset());
  const detail = createViewDetails(historyState, refresh);
  const { detailState, expanded, loadChildren, restoreExpanded } = detail;
  const target = createViewTarget(historyState, detail, { refresh, render, setStatus, clearPendingRequests });

  const { clearDetails, reset, rendering } = createViewPresentation(historyState, {
    view,
    detail,
    navigation,
    jumpTo,
    selectAgent,
    render
  });

  function render() {
    rendering.render();
  }

  bindExecutionViewControls({
    setMode: view.setMode,
    setOrder: view.setOrder,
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

  return createResponseLifecycle(historyState, {
    view,
    receiveUnavailableTarget: target.receiveUnavailableTarget,
    setStatus,
    reset,
    clearPendingRequests,
    refresh,
    detailState,
    rendering,
    render,
    loadChildren,
    restoreExpanded,
    expanded,
    clearDetails,
    receiveTarget: target.receiveTarget
  });
}

function createExecutionHistoryState() {
  const childState = createChildPageState();
  const { pages: childPages } = childState;
  const childOrders = new Map();

  const { childNewest, setChildNewest } = createChildOrder(childOrders);
  const restoration = createPageRestoration();
  const rootRequest = createRootPageRequest();

  const history = createExecutionHistory();
  const requests = createRequestQueue();
  const diagnostics = createTerminalDiagnostics();
  const jump = createJumpState();

  return {
    childState,
    childPages,
    childOrders,
    childNewest,
    setChildNewest,
    restoration,
    rootRequest,
    history,
    requests,
    diagnostics,
    jump
  };
}

function createViewState() {
  let mode = savedExecutionMode();
  let newestFirst = savedExecutionOrder();
  let agentId;
  let revision = 0;
  let agents = [];

  return {
    snapshot: () => ({ revision, agentId, grouped: mode !== "timeline", mode }),
    presentation: () => ({ newestFirst, mode, agents }),
    setMode(value) {
      mode = value;
    },
    setOrder(value) {
      newestFirst = value;
    },
    setAgentId(value) {
      agentId = value;
    },
    setAgents(value) {
      agents = value;
    },
    clearAgents() {
      agentId = undefined;
      agents = [];
    },
    advanceRevision() {
      revision++;
    }
  };
}

function wireExecutionResponses({
  view,
  historyReceivers,
  history,
  setStatus,
  reset,
  requests,
  refresh,
  detailState,
  rendering,
  render,
  childState,
  jump,
  expanded,
  diagnostics,
  receiveTarget,
  rootRequest
}) {
  const { receiveEvents, receiveAgents, receiveDetail } = createExecutionDispatch({
    receiveTarget,
    receiveChildPage: historyReceivers.receiveChildPage,
    receiveRootPage: historyReceivers.receiveRootPage,
    diagnostics,
    setAgents: view.setAgents,
    setAgentId: view.setAgentId,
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
    clearAgents: view.clearAgents,
    getSnapshot: () => ({ ...view.snapshot(), jumpSerial: jump.serial, generation: history.generation }),
    responses,
    receiveUnavailable: historyReceivers.receiveUnavailable,
    receiveAgents,
    receiveEvents,
    receiveDetail,
    setStatus
  });
}

function createHistoryReceivers({
  view,
  history,
  receiveUnavailableTarget,
  setStatus,
  reset,
  clearPendingRequests,
  requests,
  refresh,
  detailState,
  rendering,
  render,
  childState,
  restoration,
  loadChildren,
  restoreExpanded,
  jump,
  childPages,
  expanded,
  clearDetails,
  diagnostics
}) {
  const { receiveUnavailable, receiveChildPage } = createExecutionPageReceiver({
    getState: () => ({ grouped: view.snapshot().grouped, generation: history.generation }),
    receiveUnavailableTarget,
    setStatus,
    reset,
    clearPendingRequests,
    requests,
    refresh,
    detailState,
    rendering,
    render,
    childState,
    restoration,
    loadChildren,
    restoreExpanded,
    jump
  });

  const receiveRootPage = createRootHistoryReceiver({
    getState: () => ({ grouped: view.snapshot().grouped, ...history.snapshot() }),
    setState: history.update,
    restoration,
    childPages,
    expanded,
    childState,
    requests,
    rendering,
    render,
    clearDetails,
    detailState,
    diagnostics,
    refresh,
    restoreExpanded,
    jump
  });

  return { receiveUnavailable, receiveChildPage, receiveRootPage };
}

function createResponseLifecycle(
  historyState,
  {
    view,
    receiveUnavailableTarget,
    setStatus,
    reset,
    clearPendingRequests,
    refresh,
    detailState,
    rendering,
    render,
    loadChildren,
    restoreExpanded,
    expanded,
    clearDetails,
    receiveTarget
  }
) {
  const { history, requests, childState, restoration, jump, childPages, diagnostics, rootRequest } = historyState;

  const historyReceivers = createHistoryReceivers({
    view,
    history,
    receiveUnavailableTarget,
    setStatus,
    reset,
    clearPendingRequests,
    requests,
    refresh,
    detailState,
    rendering,
    render,
    childState,
    restoration,
    loadChildren,
    restoreExpanded,
    jump,
    childPages,
    expanded,
    clearDetails,
    diagnostics
  });

  return wireExecutionResponses({
    view,
    historyReceivers,
    history,
    setStatus,
    reset,
    requests,
    refresh,
    detailState,
    rendering,
    render,
    childState,
    jump,
    expanded,
    diagnostics,
    receiveTarget,
    rootRequest
  });
}

function createJumpAction(jump, requests, refresh) {
  return (target, cell = false) => {
    jump.start(target, cell);
    $("executionFilter").value = "all";
    requests.prioritize({ kind: "events", targetId: target });
    refresh();
  };
}

function createAgentSelection(view, requests, refresh, reset) {
  return (id) => {
    view.setAgentId(id);
    $("executionAgent").value = id;
    reset();
    requests.prioritize({ kind: "events" });
    refresh();
  };
}

function createViewPresentation(historyState, { view, detail, navigation, jumpTo, selectAgent, render }) {
  const { childState, childPages, history, requests, jump, rootRequest } = historyState;
  const { detailState, blockPreferences, renderedDetails, expanded, requestDetail, loadChildren, loadDetail } = detail;
  const { details, failed } = detailState;

  const { clearDetails, reset } = createExecutionReset({
    childOrders: historyState.childOrders,
    childState,
    clearHistory: history.clear,
    diagnostics: historyState.diagnostics,
    detailState,
    blockPreferences,
    renderedDetails,
    expanded,
    jump,
    rootRequest,
    restoration: historyState.restoration,
    requests,
    advanceRevision: view.advanceRevision,
    render
  });
  const rendering = createExecutionRendering({
    getState: () => ({ rows: history.rows, before: history.before, ...view.presentation() }),
    diagnostics: historyState.diagnostics,
    navigation,
    jumpTo,
    childNewest: historyState.childNewest,
    setChildNewest: historyState.setChildNewest,
    details,
    renderedDetails,
    failed,
    blockPreferences,
    selectAgent,
    requestDetail,
    expanded,
    childPages,
    loadChildren,
    loadDetail
  });

  return { clearDetails, reset, rendering };
}

function createViewDetails({ childPages, childState, requests }, refresh) {
  const detailState = createDetailState();
  const expanded = new Set();
  const blockPreferences = new Map();
  const renderedDetails = new Map();
  const loads = createExecutionLoads({ expanded, childPages, childState, detailState, requests, refresh });

  return { detailState, expanded, blockPreferences, renderedDetails, ...loads };
}

function createViewTarget(
  { jump, requests, childPages, history },
  { expanded, loadDetail },
  { refresh, render, setStatus, clearPendingRequests }
) {
  return createExecutionTarget({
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
}
