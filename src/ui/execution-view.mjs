import { renderEventDetail } from "./execution-event-detail.mjs";
import { createEventRenderer } from "./execution-event-renderer.mjs";
import { createChildOrder } from "./execution-order.mjs";
import { createRootRenderer, updateRootPagination } from "./execution-root-renderer.mjs";
import { createExecutionNavigation } from "./execution-navigation.mjs";
import { sameEvents, mergePages, mergeRootPage, executionRequest, orderedEvents, mergeDetail, stalledCursor } from "./execution-pages.mjs";
import { renderTerminalSessions, revealExecutionTarget } from "./execution-display.mjs";
import { $ } from "./dom.mjs";

export function createExecutionView(
  refresh,
  setStatus = (message) => {
    $("executionStatus").textContent = message;
  }
) {
  let mode = savedExecutionMode();
  let grouped = mode !== "timeline";
  const childPages = new Map();
  const childOrders = new Map();

  const { childNewest, setChildNewest } = createChildOrder(childOrders);
  const pendingChildren = new Set();
  let restoreRootCount = 0;
  let pendingRootBefore;

  const restoreChildCounts = new Map();
  let newestFirst = savedExecutionOrder();

  let agentId,
    generation,
    lineage,
    sourceLineage,
    before,
    revision = 0;
  const requests = createRequestQueue();
  let rows = [];
  let observedSessions = [];
  let terminalOmitted = null,
    terminalPollingUnavailable = null;
  let jumpTarget,
    jumpToCell = false,
    jumpSerial = 0,
    jumpRecovery = 0;

  function jumpTo(target, cell = false) {
    jumpSerial++;
    jumpRecovery = 0;
    jumpToCell = cell;
    jumpTarget = target;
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
  const pendingDetails = new Set();
  const expanded = new Set();
  const details = new Map();
  const failed = new Map();

  function clearDetails() {
    details.clear();
    failed.clear();
    blockPreferences.clear();
    renderedDetails.clear();
  }

  function reset() {
    childOrders.clear();
    childPages.clear();
    pendingChildren.clear();
    generation = undefined;
    lineage = undefined;
    sourceLineage = undefined;
    before = undefined;
    rows = [];
    observedSessions = [];
    terminalOmitted = null;
    terminalPollingUnavailable = null;
    clearDetails();
    expanded.clear();
    pendingDetails.clear();
    jumpSerial++;
    jumpTarget = undefined;
    pendingRootBefore = undefined;
    restoreRootCount = 0;
    restoreChildCounts.clear();
    requests.clearQueued();
    requests.clearPriority();
    revision++;
    render();
  }
  const detailRenderers = new Map();
  const childRenderers = new Map();
  const childReorders = new Map();
  let appendRootPage, reorderRoot, reconcileRoot;

  function render() {
    detailRenderers.clear();
    childRenderers.clear();
    childReorders.clear();
    const list = $("executionRows");
    const scrollTop = list.scrollTop;
    const restoreAnchor = captureScrollAnchor(list);

    navigation.close();
    list.replaceChildren();

    renderTerminalSessions(list, observedSessions, terminalOmitted, terminalPollingUnavailable);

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
          agents,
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
      rows,
      newestFirst,
      before
    })));
    $("executionMode").value = mode;
    list.scrollTop = scrollTop;
    updateRootPagination(before, newestFirst);
    $("executionOrder").value = newestFirst ? "newest" : "oldest";

    restoreAnchor();
  }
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
    if (pendingDetails.has(id)) {
      return;
    }

    failed.delete(id);
    pendingDetails.add(id);
    requests.enqueue({ kind: "detail", eventId: id, offset });
    refresh();
  }

  function loadDetail(id) {
    if (details.has(id) || failed.has(id) || pendingDetails.has(id)) {
      return;
    }

    requestDetail(id, 0);
  }
  function loadChildren(id, before) {
    if (pendingChildren.has(id)) {
      return;
    }

    pendingChildren.add(id);
    requests.enqueue({ kind: "events", parentId: id, before });
    refresh();
  }
  function changeMode() {
    mode = $("executionMode").value;
    grouped = mode !== "timeline";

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
    newestFirst = $("executionOrder").value === "newest";

    try {
      localStorage.setItem("codexUsage.executionOrder", newestFirst ? "newest" : "oldest");
    } catch {}

    if (reorderRoot) {
      reorderRoot();
    } else {
      render();
    }
  }

  function loadOlder() {
    if (before == null || pendingRootBefore === before) {
      return;
    }

    pendingRootBefore = before;
    requests.prioritize({ kind: "events", before });
    refresh();
  }

  function refreshHistory() {
    requests.prioritize({ kind: "events" });
    refresh();
  }


  bindExecutionControls({ changeMode, closeOutsideMenu, render, selectAgent, changeOrder, loadOlder, refreshHistory });

  function clearPendingRequests() {
    requests.clearQueued();
    pendingChildren.clear();
    pendingDetails.clear();
  }

  function receiveUnavailableTarget(req, data) {
    if (req.jumpSerial !== jumpSerial || (req.args.targetId ?? req.locateTarget) !== jumpTarget) {
      if (requests.hasPending()) {
        refresh();
      }

      return;
    }

    if (data?.stale && jumpRecovery++ === 0) {
      clearPendingRequests();
      requests.prioritize({ kind: "events", locateTarget: jumpTarget });
      refresh();

      return;
    }

    jumpTarget = undefined;
    setStatus("Target unavailable · refresh history", "error");

    if (data?.stale) {
      requests.prioritize({ kind: "events" });
      refresh();
    } else if (requests.hasQueued()) {
      refresh();
    }

    return;
  }

  function receiveUnavailable(req, data) {
    if (req.args.targetId || req.locateTarget) {
      return receiveUnavailableTarget(req, data);
    }

    setStatus(data?.stale ? "History changed · refresh" : "Execution unavailable", "error");

    if (data?.stale) {
      if (!grouped) {
        reset();
      } else {
        clearPendingRequests();
      }

      requests.prioritize({ kind: "events" });
      refresh();
    } else if (req.kind === "detail") {
      failed.set(req.args.eventId, req.args.offset ?? 0);
      const update = detailRenderers.get(req.args.eventId);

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

  function extendTargetPage(page, wanted, parent) {
    if (page?.events.some((event) => event.id === wanted)) {
      return false;
    }

    if (page && page.before === null) {
      jumpTarget = undefined;
      setStatus("Target unavailable in loaded history", "error");

      return true;
    }

    requests.prioritize({
      kind: "events",
      ...(parent ? { parentId: parent } : {}),
      ...(page?.before != null ? { before: page.before } : {}),
      locateTarget: jumpTarget
    });
    refresh();

    return true;
  }

  function receiveTarget(req, data) {
    if (req.jumpSerial !== jumpSerial || req.args.targetId !== jumpTarget) {
      if (requests.hasPending()) {
        refresh();
      }

      return;
    }

    // Target pages locate the ancestor; extend the loaded suffix without gaps.
    const parent = req.args.parentId;
    const page = parent ? childPages.get(parent) : { events: rows, before };
    const wanted = data.targetParent && data.targetParent !== parent ? data.targetParent : jumpTarget;

    if (extendTargetPage(page, wanted, parent)) {
      return;
    }

    if (data.targetParent && data.targetParent !== req.args.parentId) {
      expanded.add(data.targetParent);
      requests.prioritize({ kind: "events", parentId: data.targetParent, targetId: jumpTarget });
      render();
      refresh();

      return;
    }

    revealLoadedTarget(page);
  }

  function revealLoadedTarget(page) {
    expanded.add(jumpTarget);
    const targetEvent = page?.events.find((event) => event.id === jumpTarget);

    if (targetEvent?.group && !jumpToCell) {
      expanded.add("script:" + jumpTarget);
    }

    const target = jumpTarget,
      serial = jumpSerial,
      cell = jumpToCell;

    jumpTarget = undefined;
    render();
    revealExecutionTarget(target, cell, () => serial === jumpSerial);

    if (!cell && targetEvent?.kind !== "turn") {
      loadDetail(target);
    }

    if (requests.hasQueued()) {
      refresh();
    }

    return;
  }

  function receiveChildPage(req, data) {
    if (data.generation !== generation) {
      return;
    }

    const old = childPages.get(req.args.parentId);

    childPages.set(req.args.parentId, {
      events: mergePages(data.events, req.args.before != null ? (old?.events ?? []) : []),
      before: data.nextBefore
    });
    const page = childPages.get(req.args.parentId);
    const target = restoreChildCounts.get(req.args.parentId) ?? 0;

    if (page.before != null && page.events.length < target) {
      loadChildren(req.args.parentId, page.before);
    } else {
      restoreChildCounts.delete(req.args.parentId);
    }

    const update = childRenderers.get(req.args.parentId);

    if (update) {
      update();
    } else {
      render();
    }

    restoreExpanded(page.events);

    if (req.jumpSerial === jumpSerial && req.locateTarget && req.locateTarget === jumpTarget) {
      requests.prioritize({ kind: "events", parentId: req.args.parentId, targetId: jumpTarget });
      refresh();

      return;
    }

    if (requests.hasQueued()) {
      refresh();
    }

    return;
  }

  function restoreGenerationPages(data) {
    if (grouped && generation !== data.generation) {
      if (sourceLineage && sourceLineage === data.sourceLineage) {
        restoreRootCount = Math.max(restoreRootCount, rows.length);

        for (const [id, page] of childPages) {
          restoreChildCounts.set(id, Math.max(restoreChildCounts.get(id) ?? 0, page.events.length));
        }
      } else {
        restoreRootCount = 0;
        restoreChildCounts.clear();

        if (sourceLineage) {
          expanded.clear();
        }
      }

      childPages.clear();
      pendingChildren.clear();
      sourceLineage = data.sourceLineage;
    }
  }

  function scheduleRootRestoration() {
    if (grouped && before != null && rows.length < restoreRootCount) {
      requests.prioritize({ kind: "events", before });
    } else {
      restoreRootCount = 0;
    }
  }

  function renderRootUpdate(incremental, previousIds, canReconcile, previousRows) {
    if (incremental) {
      appendRootPage(rows.filter((event) => !previousIds.has(event.id)));
    } else if (canReconcile && reconcileRoot) {
      reconcileRoot(previousRows);
    } else {
      render();
    }
  }

  function skipRootUpdate(req, data) {
    if (generation !== data.generation && (!lineage || lineage !== data.lineage)) {
      clearDetails();

      if (!grouped) {
        expanded.clear();
      }

      pendingDetails.clear();
      requests.clearQueued();
    } else if (
      !req.locateTarget &&
      generation === data.generation &&
      req.args.before == null &&
      rows.length &&
      sameEvents(data.events, rows) &&
      !observedSessions.length
    ) {
      if (requests.hasPending()) {
        refresh();
      }

      return true;
    }

    return false;
  }

  function receiveRootPage(req, data) {
    restoreGenerationPages(data);

    if (skipRootUpdate(req, data)) {
      return;
    }

    const sameLineage = lineage && lineage === data.lineage;
    const previousRows = rows;
    const canReconcile =
      !!sameLineage &&
      generation === data.generation &&
      req.args.before == null &&
      !req.locateTarget &&
      !observedSessions.length &&
      terminalOmitted == null &&
      terminalPollingUnavailable == null;
    const incremental = req.args.before != null && generation === data.generation && appendRootPage;
    const previousIds = incremental ? new Set(rows.map((event) => event.id)) : null;

    generation = data.generation;
    lineage = data.lineage;

    ({ rows, before } = mergeRootPage(rows, data, req.args.before, sameLineage));

    scheduleRootRestoration();

    renderRootUpdate(incremental, previousIds, canReconcile, previousRows);

    restoreExpanded(rows);

    if (req.jumpSerial === jumpSerial && req.locateTarget === jumpTarget && jumpTarget) {
      requests.prioritize({ kind: "events", targetId: jumpTarget });
    }

    if (requests.hasPending()) {
      refresh();
    }

    return;
  }

  function receiveEvents(req, data) {
    if (!req.args.parentId && !req.args.targetId) {
      observedSessions = data.observedSessions ?? [];
      terminalOmitted = data.terminalOmitted ?? null;
      terminalPollingUnavailable = data.terminalPollingUnavailable ?? null;
    }

    if (req.args.targetId) {
      return receiveTarget(req, data);
    }

    if (req.args.parentId) {
      return receiveChildPage(req, data);
    }

    return receiveRootPage(req, data);
  }

  function receiveAgents(data) {
    agents = data.agents;
    renderAgentOptions(agents);

    agentId = data.agents[0]?.id;
    requests.prioritize({ kind: "events" });
    refresh();

    return;
  }

  function receiveDetail(req, data) {
    const event = data.event;

    failed.delete(event.id);
    details.set(event.id, mergeDetail(details.get(event.id), req.args.offset, data));
    const update = detailRenderers.get(event.id);

    if (!update) {
      render();
    } else if (expanded.has(event.id) || expanded.has("script:" + event.id)) {
      update();
    }

    if (requests.hasQueued()) {
      refresh();
    }
  }

  function rejectStalledCursor(req, data) {
    if (
      !stalledCursor(req.kind, req.args.before, data.nextBefore)
    ) {
      return false;
    }

    if (req.locateTarget === jumpTarget) {
      jumpTarget = undefined;
    }

    setStatus("History cursor did not advance", "error");

    if (requests.hasPending()) {
      refresh();
    }

    return true;
  }

  function acceptResponse(req) {
    if (!req.args.parentId && req.args.before != null && pendingRootBefore === req.args.before) {
      pendingRootBefore = undefined;
    }

    if (req.args.generation && req.args.generation !== generation) {
      return false;
    }

    if (req.kind === "detail") {
      pendingDetails.delete(req.args.eventId);
    }

    if (req.args.parentId && !req.args.targetId) {
      pendingChildren.delete(req.args.parentId);
    }

    return true;
  }

  return {
    activate() {
      reset();
      requests.prioritize({ kind: "agents" });
    },
    deactivate() {
      reset();
      agentId = undefined;
      agents = [];
      $("executionAgent").replaceChildren();
    },
    snapshot() {
      const next = requests.take();

      return executionRequest(next, { revision, jumpSerial, agentId, grouped, mode, generation });
    },
    receive(req, message) {
      if (req.revision !== revision) {
        return;
      }

      if (!acceptResponse(req)) {
        return;
      }

      const data = message.result?.structuredContent;

      if (!data?.available) {
        return receiveUnavailable(req, data);
      }

      if (rejectStalledCursor(req, data)) {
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

function savedExecutionMode() {
  let mode = "grouped";

  try {
    const saved = localStorage.getItem("codexUsage.executionMode");

    if (["grouped", "timeline", "turn"].includes(saved)) {
      mode = saved;
    }
  } catch {}

  return mode;
}

function savedExecutionOrder() {
  let newestFirst = true;

  try {
    newestFirst = localStorage.getItem("codexUsage.executionOrder") !== "oldest";
  } catch {}

  return newestFirst;
}

function captureScrollAnchor(list) {
  const anchor = Array.from(list.children).find((el) => el.dataset.eventId && el.getBoundingClientRect?.().bottom > 0);
  const anchorTop = anchor?.getBoundingClientRect?.().top;
  const keepAnchor = anchorTop != null && (window.scrollY ?? 0) > 0;

  return () => {
    if (keepAnchor) {
      const next = Array.from(list.children).find((el) => el.dataset.eventId === anchor.dataset.eventId);

      if (next) {
        window.scrollBy?.(0, next.getBoundingClientRect().top - anchorTop);
      }
    }
  };
}

function renderAgentOptions(agents) {
  const select = $("executionAgent");

  select.replaceChildren();

  for (const agent of agents) {
    const option = document.createElement("option");

    option.value = agent.id;
    option.textContent = agent.role + " · " + agent.id.slice(-8);
    select.append(option);
  }
}

function bindExecutionControls({ changeMode, closeOutsideMenu, render, selectAgent, changeOrder, loadOlder, refreshHistory }) {
  $("executionMode").onchange = changeMode;
  document.addEventListener("click", closeOutsideMenu);
  $("executionFilter").onchange = render;
  $("executionAgent").onchange = () => selectAgent($("executionAgent").value);
  $("executionOrder").onchange = changeOrder;
  $("executionOlderBottom").onclick = $("executionOlder").onclick = loadOlder;
  $("executionRefresh").onclick = refreshHistory;
}

function createRequestQueue() {
  let priority;
  const queued = [];

  return {
    prioritize(intent) { priority = intent; },
    enqueue(intent) { queued.push(intent); },
    clearPriority() { priority = undefined; },
    clearQueued() { queued.length = 0; },
    hasPending() { return !!priority || queued.length > 0; },
    hasQueued() { return queued.length > 0; },
    take() {
      const next = priority ?? queued.shift() ?? { kind: "events" };

      priority = undefined;

      return next;
    }
  };
}
