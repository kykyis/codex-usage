import { eventIcon, eventTitle, duration } from "./execution-format.mjs";

function createHeading(event, scriptLeaf) {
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

  return heading;
}

function createMetadata(event) {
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

  return meta;
}

function createStatus(event) {
  const status = document.createElement("span");

  status.className = "execution-card-status";
  const state = event.kind === "turn" ? event.status : event.group ? event.group.state : event.status;

  if (state) {
    status.textContent = state.charAt(0).toUpperCase() + state.slice(1);
    status.dataset.state = state;
  }

  return status;
}

export function createExecutionCard(event, scriptLeaf, renderNavigation, onCellJump) {
  const empty = isEmptyCard(event, scriptLeaf);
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
  const heading = createHeading(event, scriptLeaf);

  if (event.cellReference) {
    const jump = document.createElement("button");

    jump.type = "button";
    jump.textContent = "↗ Code cell";
    jump.onclick = (e) => {
      e?.preventDefault?.();
      e?.stopPropagation?.();
      onCellJump(event.cellReference);
    };
    references.append(jump);
  }

  const meta = createMetadata(event);

  if (["unlinked", "ambiguous"].includes(event.relation)) {
    heading.className += " execution-unlinked";
  }

  if (event.status === "failed") {
    heading.className += " execution-failed";
  }

  const status = createStatus(event);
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

  return { row, summary, sorting, empty };
}

function isEmptyCard(event, scriptLeaf) {
  return (
    !scriptLeaf &&
    !event.group &&
    event.outputChars === 0 &&
    event.hasArguments === false &&
    !event.processNotes?.length &&
    !event.lateCompletion &&
    !event.relation &&
    !(event.kind === "shell" && event.processId != null)
  );
}
