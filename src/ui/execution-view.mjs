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
  let mode = savedExecutionMode();
  let grouped = mode !== "timeline";
  const childState = createChildPageState();
  const { pages: childPages } = childState;
  const childOrders = new Map();

  const { childNewest, setChildNewest } = createChildOrder(childOrders);
  const restoration = createPageRestoration();
  const rootRequest = createRootPageRequest();

  let newestFirst = savedExecutionOrder();

  let agentId,
    revision = 0;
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
    diagnostics,
    navigation,
    jumpTo,
    childNewest,
    setChildNewest,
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

  return wireExecutionResponses({
    getView: () => ({ revision, agentId, grouped, mode }),
    setAgents: (value) => {
      agents = value;
    },
    setAgentId: (value) => {
      agentId = value;
    },
    clearAgents: () => {
      agentId = undefined;
      agents = [];
    },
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
    diagnostics,
    receiveTarget,
    rootRequest
  });
}

function wireExecutionResponses({
  getView,
  setAgents,
  setAgentId,
  clearAgents,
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
  diagnostics,
  receiveTarget,
  rootRequest
}) {
  const { receiveUnavailable, receiveChildPage } = createExecutionPageReceiver({
    getState: () => ({ grouped: getView().grouped, generation: history.generation }),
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
    getState: () => ({ grouped: getView().grouped, ...history.snapshot() }),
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

  const { receiveEvents, receiveAgents, receiveDetail } = createExecutionDispatch({
    receiveTarget,
    receiveChildPage,
    receiveRootPage,
    diagnostics,
    setAgents,
    setAgentId,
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
    clearAgents,
    getSnapshot: () => ({ ...getView(), jumpSerial: jump.serial, generation: history.generation }),
    responses,
    receiveUnavailable,
    receiveAgents,
    receiveEvents,
    receiveDetail,
    setStatus
  });
}
