import { isAgentOperation } from "../shared/tool-catalog.mjs";
import { $ } from "./dom.mjs";
import { eventIcon, eventTitle, eventTime, duration, detailBlock } from "./execution-format.mjs";

export function createExecutionView(
  refresh,
  setStatus = (message) => {
    $("executionStatus").textContent = message;
  }
) {
  let mode = "grouped";

  try {
    const saved = localStorage.getItem("codexUsage.executionMode");

    if (["grouped", "timeline", "turn"].includes(saved)) {
      mode = saved;
    }
  } catch {}

  let grouped = mode !== "timeline";
  const childPages = new Map();
  const childOrders = new Map();

  function childNewest(event) {
    if (childOrders.has(event.id)) {
      return childOrders.get(event.id);
    }

    let newest = false;

    try {
      newest =
        localStorage.getItem("codexUsage.executionOrder." + (event.kind === "turn" ? "turn" : "cell")) === "newest";
    } catch {}

    childOrders.set(event.id, newest);

    return newest;
  }
  const pendingChildren = new Set();
  let restoreRootCount = 0;
  let pendingRootBefore;

  function sameEvents(incoming, current) {
    const byId = new Map(current.map((event) => [event.id, event]));

    return incoming.every((event) => JSON.stringify(byId.get(event.id)) === JSON.stringify(event));
  }
  function mergePages(older, newer) {
    const seen = new Set();

    return [...older, ...newer].filter((event) => {
      if (seen.has(event.id)) {
        return false;
      }

      seen.add(event.id);

      return true;
    });
  }
  const restoreChildCounts = new Map();
  let newestFirst = true;

  try {
    newestFirst = localStorage.getItem("codexUsage.executionOrder") !== "oldest";
  } catch {}

  let agentId,
    generation,
    lineage,
    sourceLineage,
    before,
    request,
    revision = 0;
  const queue = [];
  let rows = [];
  let observedSessions = [];
  let terminalOmitted = null,
    terminalPollingUnavailable = null;
  let jumpTarget,
    jumpToCell = false,
    jumpSerial = 0,
    jumpRecovery = 0;
  let closeReferenceMenu;
  let agents = [];
  const blockPreferences = new Map();
  const renderedDetails = new Map();

  function selectAgent(id) {
    agentId = id;
    $("executionAgent").value = id;
    reset();
    request = { kind: "events" };
    refresh();
  }
  const pendingDetails = new Set();
  const expanded = new Set();
  const details = new Map();
  const failed = new Map();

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
    details.clear();
    failed.clear();
    blockPreferences.clear();
    renderedDetails.clear();
    expanded.clear();
    pendingDetails.clear();
    jumpSerial++;
    jumpTarget = undefined;
    pendingRootBefore = undefined;
    restoreRootCount = 0;
    restoreChildCounts.clear();
    queue.length = 0;
    request = undefined;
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
    const anchor = Array.from(list.children).find(
      (el) => el.dataset.eventId && el.getBoundingClientRect?.().bottom > 0
    );
    const anchorTop = anchor?.getBoundingClientRect?.().top;
    const keepAnchor = anchorTop != null && (window.scrollY ?? 0) > 0;

    closeReferenceMenu?.();
    closeReferenceMenu = undefined;
    list.replaceChildren();

    if (observedSessions.length || terminalOmitted > 0 || terminalPollingUnavailable === true) {
      const block = document.createElement("details");
      const heading = document.createElement("summary");

      heading.textContent = "Observed terminal sessions · " + observedSessions.length;
      block.append(heading);
      const notes = [
        terminalOmitted > 0 ? terminalOmitted + " omitted from snapshot" : null,
        terminalPollingUnavailable === true ? "Polling unavailable at observation" : null
      ].filter(Boolean);

      if (notes.length) {
        const note = document.createElement("div");

        note.className = "execution-meta";
        note.textContent = notes.join(" · ");
        block.append(note);
      }

      for (const session of observedSessions) {
        const line = document.createElement("div");

        line.className = "execution-meta";
        line.textContent = [
          "#" + session.processId,
          session.status ? "Last observed: " + session.status : "Status unknown",
          session.timestamp
        ]
          .filter(Boolean)
          .join(" · ");
        block.append(line);
      }

      list.append(block);
    }

    function renderNavigation(event, summary) {
      const navigation = document.createElement("span");

      navigation.className = "execution-navigation";
      function dropdown(label, links, format) {
        if (!links.length) {
          return;
        }

        const wrapper = document.createElement("span");

        wrapper.className = "execution-reference-menu";
        const toggle = document.createElement("button");

        toggle.type = "button";
        toggle.className = "execution-reference-toggle";
        toggle.textContent = label + " (" + links.length + ") ▾";
        toggle.setAttribute("aria-expanded", "false");
        const menu = document.createElement("span");

        menu.className = "execution-reference-popup";
        menu.hidden = true;
        const close = () => {
          menu.hidden = true;
          toggle.setAttribute("aria-expanded", "false");

          if (closeReferenceMenu === close) {
            closeReferenceMenu = undefined;
          }
        };

        toggle.onclick = (e) => {
          e?.preventDefault?.();
          e?.stopPropagation?.();

          if (!menu.hidden) {
            close();

            return;
          }

          closeReferenceMenu?.();
          menu.hidden = false;
          closeReferenceMenu = close;
          toggle.setAttribute("aria-expanded", "true");
        };
        wrapper.onkeydown = (e) => {
          if (e.key === "Escape") {
            close();
            toggle.focus?.();
            e.stopPropagation?.();
          }
        };
        wrapper.onfocusout = (e) => {
          if (!wrapper.contains?.(e.relatedTarget)) {
            close();
          }
        };

        for (const reference of links) {
          const jump = document.createElement("button");

          jump.type = "button";
          jump.textContent = format(reference);
          jump.onclick = (e) => {
            e?.preventDefault?.();
            e?.stopPropagation?.();
            close();
            jumpSerial++;
            jumpRecovery = 0;
            jumpToCell = false;
            jumpTarget = reference.eventId;
            $("executionFilter").value = "all";
            request = { kind: "events", targetId: reference.eventId };
            refresh();
          };
          menu.append(jump);
        }

        wrapper.append(toggle, menu);
        navigation.append(wrapper);
      }
      dropdown("↗ Outgoing", event.processReferences ?? [], (ref) => "Process #" + ref.processId);
      dropdown("↙ Incoming", event.processBackReferences ?? [], (ref) => {
        const time = eventTime(ref.timestamp);

        return "Script · " + [time.minute, time.second].filter(Boolean).join(" · ");
      });

      if (navigation.children.length) {
        summary.append(navigation);
      }
    }
    function renderDiagnostics(event, row) {
      const notes = [...(event.processNotes ?? [])];

      if (event.relation && !["direct"].includes(event.relation)) {
        notes.push("Relation: " + event.relation);
      }

      if (event.lateCompletion === "after_terminal") {
        notes.push("Completed after cell");
      }

      if (event.lateCompletion === "after_observation") {
        notes.push("Completed after last observation");
      }

      if (event.kind === "shell" && event.lateCompletion && event.processId == null) {
        notes.push("Process ID unavailable");
      }

      if (event.kind === "shell" && event.processId != null && !event.processBackReferences?.length) {
        notes.push("No referencing cell found");
      }

      if (!notes.length) {
        return;
      }

      const block = document.createElement("div");

      block.className = "execution-diagnostics";
      block.textContent = "Diagnostics · " + notes.join(" · ");
      row.append(block);
    }
    function renderEventDetail(event, detailRow) {
      renderDiagnostics(event, detailRow);
      const detail = details.get(event.id);
      const cached = renderedDetails.get(event.id);

      if (detail && cached?.detail === detail) {
        detailRow.append(cached.node);
      } else {
        const node = detailBlock(
          event,
          detail ? detail.text : failed.has(event.id) ? "Detail unavailable" : "Loading…",
          !!detail,
          detail,
          blockPreferences
        );

        if (detail) {
          renderedDetails.set(event.id, { detail, node });
        }

        detailRow.append(node);
      }

      for (const target of detail?.agentTargets ?? []) {
        const agent = agents.find((a) => a.id === target);

        if (!agent) {
          continue;
        }

        const jump = document.createElement("button");

        jump.textContent = "Open " + agent.role;
        jump.onclick = () => selectAgent(target);
        detailRow.append(jump);
      }

      if (detail?.agentThreadId && agents.some((agent) => agent.id === detail.agentThreadId)) {
        const jump = document.createElement("button");

        jump.textContent = "Open " + (detail.agentPath ?? "subagent");
        jump.onclick = () => selectAgent(detail.agentThreadId);
        detailRow.append(jump);
      }

      if (failed.has(event.id) || detail?.nextOffset != null) {
        const more = document.createElement("button");

        more.textContent = failed.has(event.id) ? "Retry" : "Load more output";
        more.onclick = () => {
          if (pendingDetails.has(event.id)) {
            return;
          }

          const offset = failed.get(event.id) ?? detail?.nextOffset ?? 0;

          failed.delete(event.id);
          pendingDetails.add(event.id);
          queue.push({ kind: "detail", eventId: event.id, offset });
          refresh();
        };
        detailRow.append(more);
      }
    }
    function renderEvent(event, container, nested = false, scriptLeaf = false) {
      const filter = $("executionFilter").value;

      if (
        !scriptLeaf &&
        filter &&
        filter !== "all" &&
        event.kind !== filter &&
        !(filter === "agent_operation" && isAgentOperation(event)) &&
        !event.group?.childKinds?.includes(filter)
      ) {
        return;
      }

      const time = eventTime(event.timestamp);
      const empty =
        !scriptLeaf &&
        !event.group &&
        event.outputChars === 0 &&
        event.hasArguments === false &&
        !event.processNotes?.length &&
        !event.lateCompletion &&
        !event.relation &&
        !(event.kind === "shell" && event.processId != null);
      const row = document.createElement(empty ? "div" : "details");

      if (scriptLeaf) {
        row.dataset.scriptId = event.id;
      } else {
        row.dataset.eventId = event.id;
      }

      if (empty) {
        row.className = "execution-empty";
      }

      const summary = document.createElement(empty ? "div" : "summary");

      summary.className = "execution-card-grid";
      const references = document.createElement("span");

      references.className = "execution-card-references";
      const heading = document.createElement("span");

      heading.className = "execution-heading";
      const icon = eventIcon(
        (event.title === "Grouped tool call" && !event.group) || scriptLeaf ? { kind: "script" } : event
      );

      if (icon) {
        heading.append(icon);
      }

      const title = document.createElement("span");

      title.textContent =
        event.kind === "turn"
          ? "Turn · " + event.turnId.slice(-8)
          : event.group
            ? "Code cell"
            : scriptLeaf || event.title === "Grouped tool call"
              ? "Script"
              : eventTitle(event);
      title.className = "execution-event-title";
      title.title = event.kind === "turn" ? event.turnId : title.textContent;
      heading.append(title);
      const timestamp = document.createElement("span");

      timestamp.className = "execution-timestamp";
      const date = new Date(event.timestamp);

      timestamp.textContent =
        event.timestamp && Number.isFinite(date.getTime())
          ? String(date.getDate()).padStart(2, "0") +
            "/" +
            String(date.getMonth() + 1).padStart(2, "0") +
            "/" +
            date.getFullYear() +
            " · " +
            [date.getHours(), date.getMinutes(), date.getSeconds()].map((v) => String(v).padStart(2, "0")).join(":") +
            "." +
            String(date.getMilliseconds()).padStart(3, "0")
          : "Time unknown";
      heading.append(timestamp);

      if (event.cellReference) {
        const jump = document.createElement("button");

        jump.type = "button";
        jump.textContent = "↗ Code cell";
        jump.onclick = (e) => {
          e?.preventDefault?.();
          e?.stopPropagation?.();
          jumpSerial++;
          jumpRecovery = 0;
          jumpToCell = true;
          jumpTarget = event.cellReference;
          $("executionFilter").value = "all";
          request = { kind: "events", targetId: jumpTarget };
          refresh();
        };
        references.append(jump);
      }

      const meta = document.createElement("span");

      meta.className = "execution-meta";
      const attributes = [
        event.durationMs != null ? "◷ " + duration(event.durationMs) : null,
        event.kind === "turn" && event.ttftMs != null ? "TTFT: " + duration(event.ttftMs) : null,
        event.outputChars == null
          ? null
          : event.outputChars === 0
            ? "Empty"
            : event.outputChars.toLocaleString("en-US") + (event.outputFormat === "json" ? " JSON chars" : " chars"),
        event.group ? event.group.childCount + (event.group.childCount === 1 ? " event" : " events") : null,
        event.kind === "shell" && event.processId != null ? "PID: " + event.processId : null,
        event.kind === "shell" && event.exitCode != null ? "Exit code: " + event.exitCode : null
      ].filter(Boolean);

      for (const value of attributes) {
        const attribute = document.createElement("span");

        attribute.className = "execution-attribute";
        attribute.textContent = value;
        meta.append(attribute);
      }

      if (["unlinked", "ambiguous"].includes(event.relation)) {
        heading.className += " execution-unlinked";
      }

      if (event.status === "failed") {
        heading.className += " execution-failed";
      }

      const status = document.createElement("span");

      status.className = "execution-card-status";
      const state = event.kind === "turn" ? event.status : event.group ? event.group.state : event.status;

      if (state) {
        status.textContent = state.charAt(0).toUpperCase() + state.slice(1);
        status.dataset.state = state;
      }

      const sorting = document.createElement("div");

      sorting.className = "execution-container-toolbar";
      summary.append(heading, meta, references, status);

      if (event.group?.referenceCount != null) {
        if (event.group.referenceCount) {
          const count = document.createElement("span");

          count.className = "execution-reference-count";
          count.textContent =
            event.group.referenceCount + " " + (event.group.referenceCount === 1 ? "reference" : "references");
          references.append(count);
        }
      } else {
        renderNavigation(event, references);
      }

      if (event.group) {
        const sort = document.createElement("button");

        sort.type = "button";
        sort.className = "execution-child-order";
        sort.textContent = childNewest(event) ? "↓ Newest first" : "↑ Oldest first";
        sort.onclick = (e) => {
          e?.preventDefault?.();
          e?.stopPropagation?.();
          const next = !childNewest(event);

          childOrders.set(event.id, next);

          try {
            localStorage.setItem(
              "codexUsage.executionOrder." + (event.kind === "turn" ? "turn" : "cell"),
              next ? "newest" : "oldest"
            );
          } catch {}

          sort.textContent = next ? "↓ Newest first" : "↑ Oldest first";
          childReorders.get(event.id)?.();
        };
        sorting.append(sort);
      }

      row.append(summary);
      const expansionKey = scriptLeaf ? "script:" + event.id : event.id;

      if (empty) {
        container.append(row);

        return;
      }

      if (!event.group) {
        const update = () => {
          while (row.children.length > 1) {
            const last = row.children[row.children.length - 1];

            if (last.remove) {
              last.remove();
            } else {
              row.children.pop();
            }
          }

          renderEventDetail(event, row);
        };

        detailRenderers.set(event.id, update);

        if (expanded.has(expansionKey)) {
          update();
        }
      }

      if (event.group) {
        const children = document.createElement("div");

        children.className = "execution-children";
        const pagination = document.createElement("span");

        pagination.className = "execution-toolbar-pagination";
        sorting.insertBefore?.(pagination, sorting.children[0] ?? null);

        if (!sorting.insertBefore) {
          sorting.append(pagination);
        }

        row.append(sorting);
        const update = () => {
          const previous = Array.from(children.children);
          const existing = new Map(
            previous.filter((node) => node.dataset?.eventId).map((node) => [node.dataset.eventId, node])
          );
          const script = previous.find((node) => node.dataset?.scriptId);
          const desired = document.createDocumentFragment?.();
          const destination = desired ?? children;

          if (!desired) {
            children.replaceChildren();
          }

          if (event.kind !== "turn") {
            if (script) {
              destination.append(script);
            } else {
              renderEvent({ ...event, group: undefined }, destination, true, true);
            }
          }

          const page = childPages.get(event.id);
          const newest = childNewest(event);
          const more =
            event.group.childCount && (!page || page.before != null) ? document.createElement("button") : null;

          if (more) {
            more.textContent = "Load older events";
            more.onclick = () => loadChildren(event.id, page?.before);
          }

          pagination.replaceChildren();

          if (more && !newest) {
            pagination.append(more);
          }

          const events = page?.events ?? [];

          for (const child of newest ? [...events].reverse() : events) {
            const node = existing.get(child.id);

            if (node) {
              destination.append(node);
            } else {
              renderEvent(child, destination, true);
            }
          }

          if (more && newest) {
            destination.append(more);
          }

          if (desired) {
            children.replaceChildren();
            children.append(desired);
          }
        };

        childRenderers.set(event.id, update);
        update();
        childReorders.set(event.id, () => {
          if (!children.insertBefore) {
            update();

            return;
          }

          const nodes = Array.from(children.children);
          const script = nodes.find((node) => node.dataset?.scriptId);
          const more =
            pagination.children[0] ??
            nodes.find((node) => node.textContent === "Load older events" && !node.dataset?.eventId);
          const byId = new Map(
            nodes.filter((node) => node.dataset?.eventId).map((node) => [node.dataset.eventId, node])
          );
          const newest = childNewest(event);
          const events = childPages.get(event.id)?.events ?? [];
          const ordered = [];

          if (script) {
            ordered.push(script);
          }

          if (more && !newest) {
            if (more.parentNode === children) {
              more.remove();
            } else if (Array.isArray(children.children) && children.children.includes(more)) {
              children.children.splice(children.children.indexOf(more), 1);
            }

            pagination.replaceChildren();
            pagination.append(more);
          }

          for (const child of newest ? [...events].reverse() : events) {
            const node = byId.get(child.id);

            if (node) {
              ordered.push(node);
            }
          }

          if (more && newest) {
            pagination.replaceChildren();
            ordered.push(more);
          }

          for (let i = 0; i < ordered.length; i++) {
            const node = ordered[i];
            const anchor = children.children[i] ?? null;

            if (node !== anchor) {
              if (children.moveBefore && node.parentNode === children) {
                children.moveBefore(node, anchor);
              } else {
                children.insertBefore(node, anchor);
              }
            }
          }
        });
        row.append(children);
      }

      row.open = expanded.has(expansionKey);
      row.ontoggle = () => {
        if (row.open === expanded.has(expansionKey)) {
          return;
        }

        if (row.open) {
          expanded.add(expansionKey);
        } else {
          expanded.delete(expansionKey);
        }

        if (row.open && event.group?.childCount && !childPages.has(event.id)) {
          loadChildren(event.id);
        }

        if (row.open && !event.group) {
          detailRenderers.get(event.id)?.();
          loadDetail(event.id);
        }
      };
      container.append(row);
    }

    for (const event of newestFirst ? [...rows].reverse() : rows) {
      renderEvent(event, list);
    }

    appendRootPage = (events) => {
      const fragment = document.createDocumentFragment?.();

      if (!fragment || (!newestFirst && !list.insertBefore)) {
        render();

        return;
      }

      const anchor = Array.from(list.children).find((el) => el.dataset.eventId);
      const top = anchor?.getBoundingClientRect?.().top;

      for (const event of newestFirst ? [...events].reverse() : events) {
        renderEvent(event, fragment);
      }

      if (newestFirst) {
        list.append(fragment);
      } else {
        list.insertBefore(fragment, anchor ?? null);
      }

      if (!newestFirst && top != null && anchor) {
        window.scrollBy?.(0, anchor.getBoundingClientRect().top - top);
      }

      $("executionOlder").hidden = before == null || newestFirst;
      $("executionOlderBottom").hidden = before == null || !newestFirst;
    };
    reconcileRoot = (previous) => {
      const old = new Map(previous.map((event) => [event.id, event]));
      const nodes = new Map(
        Array.from(list.children)
          .filter((node) => node.dataset?.eventId)
          .map((node) => [node.dataset.eventId, node])
      );
      const fragment = document.createDocumentFragment?.();

      if (!fragment || !list.insertBefore) {
        render();

        return;
      }

      const wanted = new Set(rows.map((event) => event.id));

      for (const [id, node] of nodes) {
        if (!wanted.has(id)) {
          if (node.remove) {
            node.remove();
          } else {
            list.children.splice(list.children.indexOf(node), 1);
          }
        }
      }

      for (const event of newestFirst ? [...rows].reverse() : rows) {
        let node = nodes.get(event.id);

        if (node && JSON.stringify(old.get(event.id)) !== JSON.stringify(event)) {
          if (node.remove) {
            node.remove();
          } else {
            list.children.splice(list.children.indexOf(node), 1);
          }

          node = undefined;
        }

        if (!node) {
          const staging = document.createDocumentFragment();

          renderEvent(event, staging);
          node = staging.children[0];
        }

        if (node) {
          list.insertBefore(node, null);
        }
      }

      $("executionOlder").hidden = before == null || newestFirst;
      $("executionOlderBottom").hidden = before == null || !newestFirst;
    };
    reorderRoot = () => {
      const nodes = Array.from(list.children).filter((node) => node.dataset.eventId);

      if (!list.insertBefore) {
        render();

        return;
      }

      const byId = new Map(nodes.map((node) => [node.dataset.eventId, node]));

      for (const event of newestFirst ? [...rows].reverse() : rows) {
        const node = byId.get(event.id);

        if (node) {
          list.insertBefore(node, null);
        }
      }

      $("executionOlder").hidden = before == null || newestFirst;
      $("executionOlderBottom").hidden = before == null || !newestFirst;
    };
    $("executionMode").value = mode;
    list.scrollTop = scrollTop;
    $("executionOlder").hidden = before == null || newestFirst;
    $("executionOlderBottom").hidden = before == null || !newestFirst;
    $("executionOrder").value = newestFirst ? "newest" : "oldest";

    if (keepAnchor) {
      const next = Array.from(list.children).find((el) => el.dataset.eventId === anchor.dataset.eventId);

      if (next) {
        window.scrollBy?.(0, next.getBoundingClientRect().top - anchorTop);
      }
    }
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
  function loadDetail(id) {
    if (details.has(id) || failed.has(id) || pendingDetails.has(id)) {
      return;
    }

    pendingDetails.add(id);
    queue.push({ kind: "detail", eventId: id, offset: 0 });
    refresh();
  }
  function loadChildren(id, before) {
    if (pendingChildren.has(id)) {
      return;
    }

    pendingChildren.add(id);
    queue.push({ kind: "events", parentId: id, before });
    refresh();
  }
  $("executionMode").onchange = () => {
    mode = $("executionMode").value;
    grouped = mode !== "timeline";

    try {
      localStorage.setItem("codexUsage.executionMode", mode);
    } catch {}

    reset();
    request = { kind: "events" };
    refresh();
  };
  document.addEventListener("click", (event) => {
    if (!event.target?.closest?.(".execution-reference-menu")) {
      closeReferenceMenu?.();
    }
  });
  $("executionFilter").onchange = render;
  $("executionAgent").onchange = () => {
    selectAgent($("executionAgent").value);
  };
  $("executionOrder").onchange = () => {
    newestFirst = $("executionOrder").value === "newest";

    try {
      localStorage.setItem("codexUsage.executionOrder", newestFirst ? "newest" : "oldest");
    } catch {}

    if (reorderRoot) {
      reorderRoot();
    } else {
      render();
    }
  };
  $("executionOlderBottom").onclick = $("executionOlder").onclick = () => {
    if (before == null || pendingRootBefore === before) {
      return;
    }

    pendingRootBefore = before;
    request = { kind: "events", before };
    refresh();
  };
  $("executionRefresh").onclick = () => {
    request = { kind: "events" };
    refresh();
  };

  return {
    activate() {
      reset();
      request = { kind: "agents" };
    },
    deactivate() {
      reset();
      agentId = undefined;
      agents = [];
      $("executionAgent").replaceChildren();
    },
    snapshot() {
      const next = request ?? queue.shift() ?? { kind: "events" };

      request = undefined;
      const { kind, locateTarget, ...args } = next;

      return {
        execution: true,
        revision,
        kind,
        locateTarget,
        jumpSerial,
        args:
          kind === "agents"
            ? {}
            : {
                ...args,
                ...(agentId ? { agentId } : {}),
                ...(kind === "events" && grouped ? { view: mode } : {}),
                ...(generation && (kind === "detail" || args.before != null || args.parentId || args.targetId)
                  ? { generation }
                  : {})
              }
      };
    },
    receive(req, message) {
      if (req.revision !== revision) {
        return;
      }

      if (!req.args.parentId && req.args.before != null && pendingRootBefore === req.args.before) {
        pendingRootBefore = undefined;
      }

      if (req.args.generation && req.args.generation !== generation) {
        return;
      }

      if (req.kind === "detail") {
        pendingDetails.delete(req.args.eventId);
      }

      if (req.args.parentId && !req.args.targetId) {
        pendingChildren.delete(req.args.parentId);
      }

      const data = message.result?.structuredContent;

      if (!data?.available) {
        if (req.args.targetId || req.locateTarget) {
          if (req.jumpSerial !== jumpSerial || (req.args.targetId ?? req.locateTarget) !== jumpTarget) {
            if (request || queue.length) {
              refresh();
            }

            return;
          }

          if (data?.stale && jumpRecovery++ === 0) {
            queue.length = 0;
            pendingChildren.clear();
            pendingDetails.clear();
            request = { kind: "events", locateTarget: jumpTarget };
            refresh();

            return;
          }

          jumpTarget = undefined;
          setStatus("Target unavailable · refresh history", "error");

          if (data?.stale) {
            request = { kind: "events" };
            refresh();
          } else if (queue.length) {
            refresh();
          }

          return;
        }

        setStatus(data?.stale ? "History changed · refresh" : "Execution unavailable", "error");

        if (data?.stale) {
          if (!grouped) {
            reset();
          } else {
            queue.length = 0;
            pendingChildren.clear();
            pendingDetails.clear();
          }

          request = { kind: "events" };
          refresh();
        } else if (req.kind === "detail") {
          failed.set(req.args.eventId, req.args.offset ?? 0);
          const update = detailRenderers.get(req.args.eventId);

          if (update) {
            update();
          } else {
            render();
          }

          if (queue.length) {
            refresh();
          }
        } else if (request || queue.length) {
          refresh();
        }

        return;
      }

      if (
        req.kind === "events" &&
        req.args.before != null &&
        data.nextBefore != null &&
        data.nextBefore >= req.args.before
      ) {
        if (req.locateTarget === jumpTarget) {
          jumpTarget = undefined;
        }

        setStatus("History cursor did not advance", "error");

        if (request || queue.length) {
          refresh();
        }

        return;
      }

      setStatus(data.gaps ? "Partial history" : "Local history");

      if (req.kind === "agents") {
        const select = $("executionAgent");

        select.replaceChildren();
        agents = data.agents;

        for (const agent of agents) {
          const option = document.createElement("option");

          option.value = agent.id;
          option.textContent = agent.role + " · " + agent.id.slice(-8);
          select.append(option);
        }

        agentId = data.agents[0]?.id;
        request = { kind: "events" };
        refresh();

        return;
      }

      if (req.kind === "events") {
        if (!req.args.parentId && !req.args.targetId) {
          observedSessions = data.observedSessions ?? [];
          terminalOmitted = data.terminalOmitted ?? null;
          terminalPollingUnavailable = data.terminalPollingUnavailable ?? null;
        }

        if (req.args.targetId) {
          if (req.jumpSerial !== jumpSerial || req.args.targetId !== jumpTarget) {
            if (request || queue.length) {
              refresh();
            }

            return;
          }

          // Target pages locate the ancestor; extend the loaded suffix without gaps.
          const parent = req.args.parentId;
          const page = parent ? childPages.get(parent) : { events: rows, before };
          const wanted = data.targetParent && data.targetParent !== parent ? data.targetParent : jumpTarget;

          if (!page?.events.some((event) => event.id === wanted)) {
            if (page && page.before === null) {
              jumpTarget = undefined;
              setStatus("Target unavailable in loaded history", "error");

              return;
            }

            request = {
              kind: "events",
              ...(parent ? { parentId: parent } : {}),
              ...(page?.before != null ? { before: page.before } : {}),
              locateTarget: jumpTarget
            };
            refresh();

            return;
          }

          if (data.targetParent && data.targetParent !== req.args.parentId) {
            expanded.add(data.targetParent);
            request = { kind: "events", parentId: data.targetParent, targetId: jumpTarget };
            render();
            refresh();

            return;
          }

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
          const reveal = () => {
            if (serial !== jumpSerial) {
              return;
            }

            const list = $("executionRows");
            const find = (key) =>
              Array.from(list.querySelectorAll?.("[data-" + key + "-id]") ?? []).find(
                (node) => node.dataset[key + "Id"] === target
              );
            const node = (!cell ? find("script") : undefined) ?? find("event");

            node?.scrollIntoView?.({ block: "center" });
            node?.animate?.([{ outline: "2px solid #60a5fa" }, { outline: "2px solid transparent" }], {
              duration: 1800
            });
          };

          if (typeof window.requestAnimationFrame === "function") {
            window.requestAnimationFrame(reveal);
          } else {
            reveal();
          }

          if (!cell && targetEvent?.kind !== "turn") {
            loadDetail(target);
          }

          if (queue.length) {
            refresh();
          }

          return;
        }

        if (req.args.parentId) {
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
            request = { kind: "events", parentId: req.args.parentId, targetId: jumpTarget };
            refresh();

            return;
          }

          if (queue.length) {
            refresh();
          }

          return;
        }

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

        if (generation !== data.generation && (!lineage || lineage !== data.lineage)) {
          details.clear();
          failed.clear();
          blockPreferences.clear();
          renderedDetails.clear();

          if (!grouped) {
            expanded.clear();
          }

          pendingDetails.clear();
          queue.length = 0;
        } else if (
          !req.locateTarget &&
          generation === data.generation &&
          req.args.before == null &&
          rows.length &&
          sameEvents(data.events, rows) &&
          !observedSessions.length
        ) {
          if (request || queue.length) {
            refresh();
          }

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

        if (req.args.before != null) {
          rows = mergePages(data.events, rows);
        } else if (sameLineage && rows.length) {
          const incoming = new Map(data.events.map((event) => [event.id, event]));
          const overlap = rows.some((event) => incoming.has(event.id));
          const existing = new Set(rows.map((event) => event.id));

          rows = overlap
            ? [
                ...rows.map((event) => incoming.get(event.id) ?? event),
                ...data.events.filter((event) => !existing.has(event.id))
              ]
            : data.events;

          if (overlap && rows.every((event) => Number.isFinite(Date.parse(event.timestamp)))) {
            rows.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || Number(a.id) - Number(b.id));
          }
        } else {
          rows = data.events;
        }

        before =
          req.args.before != null
            ? data.nextBefore
            : sameLineage
              ? Math.max(0, data.total - rows.length) || null
              : data.nextBefore;

        if (data.total == null) {
          before = data.nextBefore;
        }

        if (grouped && before != null && rows.length < restoreRootCount) {
          request = { kind: "events", before };
        } else {
          restoreRootCount = 0;
        }

        if (incremental) {
          appendRootPage(rows.filter((event) => !previousIds.has(event.id)));
        } else if (canReconcile && reconcileRoot) {
          reconcileRoot(previousRows);
        } else {
          render();
        }

        restoreExpanded(rows);

        if (req.jumpSerial === jumpSerial && req.locateTarget === jumpTarget && jumpTarget) {
          request = { kind: "events", targetId: jumpTarget };
        }

        if (request || queue.length) {
          refresh();
        }

        return;
      }

      const event = data.event;

      failed.delete(event.id);
      const previous = details.get(event.id);
      const prefix = req.args.offset ? (previous?.text ?? "") : "";

      details.set(event.id, { ...event, text: prefix + (event.text ?? ""), nextOffset: data.nextOffset });
      const update = detailRenderers.get(event.id);

      if (update) {
        if (expanded.has(event.id) || expanded.has("script:" + event.id)) {
          update();
        }
      } else {
        render();
      }

      if (queue.length) {
        refresh();
      }
    }
  };
}
