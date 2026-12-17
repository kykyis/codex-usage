import { attachExecutionChildren } from "./execution-child-renderer.mjs";
import { createExecutionCard } from "./execution-card.mjs";
import { renderEventDetail } from "./execution-event-detail.mjs";
import { isAgentOperation } from "../shared/tool-catalog.mjs";
import { $ } from "./dom.mjs";

export function createEventRenderer({ navigation, jumpTo, childNewest, setChildNewest, childReorders, detailRenderers, details, renderedDetails, failed, blockPreferences, selectAgent, pendingDetails, queue, refresh, expanded, childPages, loadChildren, childRenderers, loadDetail, getAgents }) {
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

    const { row, summary, sorting, empty } = createExecutionCard(event, scriptLeaf, navigation.renderNavigation, (target) => jumpTo(target, true));

    if (event.group) {
      const sort = document.createElement("button");

      sort.type = "button";
      sort.className = "execution-child-order";
      sort.textContent = childNewest(event) ? "↓ Newest first" : "↑ Oldest first";
      sort.onclick = (e) => {
        e?.preventDefault?.();
        e?.stopPropagation?.();
        const next = !childNewest(event);

        setChildNewest(event, next);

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

        renderEventDetail(event, row, { details, renderedDetails, failed, blockPreferences, agents: getAgents(), selectAgent, pendingDetails, queue, refresh });
      };

      detailRenderers.set(event.id, update);

      if (expanded.has(expansionKey)) {
        update();
      }
    }

    if (event.group) {
      attachExecutionChildren(event, row, sorting, { childPages, childNewest, loadChildren, renderEvent, childRenderers, childReorders });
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
  return renderEvent;
}
