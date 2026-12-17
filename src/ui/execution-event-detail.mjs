import { detailBlock } from "./execution-format.mjs";
import { renderDiagnostics } from "./execution-display.mjs";

export function renderEventDetail(event, detailRow, { details, renderedDetails, failed, blockPreferences, agents, selectAgent, pendingDetails, queue, refresh }) {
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
