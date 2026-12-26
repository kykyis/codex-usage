import { $ } from "./dom.mjs";

export function renderDiagnostics(event, row) {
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

export function renderTerminalSessions(list, observedSessions, terminalOmitted, terminalPollingUnavailable) {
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
}

export function revealExecutionTarget(target, cell, isCurrent) {
  const reveal = () => {
    if (!isCurrent()) {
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
}
