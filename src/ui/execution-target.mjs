export function createExecutionTarget({
  jump,
  requests,
  expanded,
  getPage,
  refresh,
  render,
  revealExecutionTarget,
  loadDetail,
  setStatus,
  clearPendingRequests
}) {
  function receiveUnavailableTarget(req, data) {
    if (req.jumpSerial !== jump.serial || (req.args.targetId ?? req.locateTarget) !== jump.target) {
      if (requests.hasPending()) {
        refresh();
      }

      return;
    }

    if (data?.stale && jump.retry()) {
      clearPendingRequests();
      requests.prioritize({ kind: "events", locateTarget: jump.target });
      refresh();

      return;
    }

    jump.clear();
    setStatus("Target unavailable · refresh history", "error");

    if (data?.stale) {
      requests.prioritize({ kind: "events" });
      refresh();
    } else if (requests.hasQueued()) {
      refresh();
    }

    return;
  }

  function extendTargetPage(page, wanted, parent) {
    if (page?.events.some((event) => event.id === wanted)) {
      return false;
    }

    if (page && page.before === null) {
      jump.clear();
      setStatus("Target unavailable in loaded history", "error");

      return true;
    }

    requests.prioritize({
      kind: "events",
      ...(parent ? { parentId: parent } : {}),
      ...(page?.before != null ? { before: page.before } : {}),
      locateTarget: jump.target
    });
    refresh();

    return true;
  }

  function receiveTarget(req, data) {
    if (req.jumpSerial !== jump.serial || req.args.targetId !== jump.target) {
      if (requests.hasPending()) {
        refresh();
      }

      return;
    }

    // Target pages locate the ancestor; extend the loaded suffix without gaps.
    const parent = req.args.parentId;
    const page = getPage(parent);
    const wanted = data.targetParent && data.targetParent !== parent ? data.targetParent : jump.target;

    if (extendTargetPage(page, wanted, parent)) {
      return;
    }

    if (data.targetParent && data.targetParent !== req.args.parentId) {
      expanded.add(data.targetParent);
      requests.prioritize({ kind: "events", parentId: data.targetParent, targetId: jump.target });
      render();
      refresh();

      return;
    }

    revealLoadedTarget(page, { expanded, jump, render, revealExecutionTarget, loadDetail, requests, refresh });
  }

  return { receiveTarget, receiveUnavailableTarget };
}

function revealLoadedTarget(page, { expanded, jump, render, revealExecutionTarget, loadDetail, requests, refresh }) {
  expanded.add(jump.target);
  const targetEvent = page?.events.find((event) => event.id === jump.target);

  if (targetEvent?.group && !jump.cell) {
    expanded.add("script:" + jump.target);
  }

  const target = jump.target,
    serial = jump.serial,
    cell = jump.cell;

  jump.clear();
  render();
  revealExecutionTarget(target, cell, () => serial === jump.serial);

  if (!cell && targetEvent?.kind !== "turn") {
    loadDetail(target);
  }

  if (requests.hasQueued()) {
    refresh();
  }

  return;
}
