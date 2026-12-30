import { detailBlock } from "./execution-code.mjs";
import { renderDiagnostics } from "./execution-display.mjs";

export function renderEventDetail(
  event,
  detailRow,
  { details, renderedDetails, failed, blockPreferences, agents, selectAgent, requestDetail }
) {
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

  renderAgentLinks(detailRow, detail, agents, selectAgent);

  if (failed.has(event.id) || detail?.nextOffset != null) {
    const more = document.createElement("button");

    more.textContent = failed.has(event.id) ? "Retry" : "Load more output";
    more.onclick = () => {
      requestDetail(event.id, failed.get(event.id) ?? detail?.nextOffset ?? 0);
    };
    detailRow.append(more);
  }
}

function appendAgentButton(row, label, onClick) {
  const button = document.createElement("button");

  button.textContent = "Open " + label;
  button.onclick = onClick;
  row.append(button);
}

function renderAgentLinks(detailRow, detail, agents, selectAgent) {
  for (const target of detail?.agentTargets ?? []) {
    const agent = agents.find((a) => a.id === target);

    if (!agent) {
      continue;
    }

    appendAgentButton(detailRow, agent.role, () => selectAgent(target));
  }

  if (detail?.agentThreadId && agents.some((agent) => agent.id === detail.agentThreadId)) {
    appendAgentButton(detailRow, detail.agentPath ?? "subagent", () => selectAgent(detail.agentThreadId));
  }
}
