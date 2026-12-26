import { sameEvents, mergeRootPage, executionRequest, stalledCursor, rootRenderStrategy } from "./execution-pages.mjs";
import { renderAgentOptions } from "./execution-controls.mjs";
import { $ } from "./dom.mjs";

export function createExecutionResponseGuard({
  getGeneration,
  jump,
  requests,
  rootRequest,
  detailState,
  childState,
  setStatus,
  refresh
}) {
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

export function createRootHistoryReceiver({
  getState,
  setState,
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
}) {
  const { restoreGenerationPages, scheduleRootRestoration, renderRootUpdate, skipRootUpdate } =
    createRootHistoryOperations({
      getState,
      setState,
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
      refresh
    });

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
      hasTerminalDiagnostics: diagnosticsChanged || diagnostics.hasDiagnostics,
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

export function createExecutionPageReceiver({
  getState,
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

export function createExecutionDispatch({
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

export function createExecutionLifecycle({
  reset,
  requests,
  clearAgents,
  getSnapshot,
  responses,
  receiveUnavailable,
  receiveAgents,
  receiveEvents,
  receiveDetail,
  setStatus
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

function createRootHistoryOperations({
  getState,
  setState,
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
  refresh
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

  return { restoreGenerationPages, scheduleRootRestoration, renderRootUpdate, skipRootUpdate };
}
