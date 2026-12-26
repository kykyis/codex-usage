import { orderedEvents } from "./execution-pages.mjs";
export function attachExecutionChildren(
  event,
  row,
  sorting,
  { childPages, childNewest, loadChildren, renderEvent, childRenderers, childReorders }
) {
  const children = document.createElement("div");

  children.className = "execution-children";
  const pagination = document.createElement("span");

  pagination.className = "execution-toolbar-pagination";
  sorting.insertBefore(pagination, sorting.children[0] ?? null);

  row.append(sorting);

  const update = () => {
    const { script, byId: existing } = currentNodes(children, pagination);
    const destination = document.createDocumentFragment();

    if (event.kind !== "turn") {
      if (script) {
        destination.append(script);
      } else {
        renderEvent({ ...event, group: undefined }, destination, true, true);
      }
    }

    const page = childPages.get(event.id);
    const newest = childNewest(event);
    const more = event.group.childCount && (!page || page.before != null) ? document.createElement("button") : null;

    if (more) {
      more.textContent = "Load older events";
      more.onclick = () => loadChildren(event.id, page?.before);
    }

    pagination.replaceChildren();

    if (more && !newest) {
      pagination.append(more);
    }

    const events = page?.events ?? [];

    for (const child of orderedEvents(events, newest)) {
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

    children.replaceChildren(destination);
  };

  childRenderers.set(event.id, update);
  update();
  childReorders.set(event.id, () => {
    const { script, more, byId } = currentNodes(children, pagination);
    const newest = childNewest(event);
    const events = childPages.get(event.id)?.events ?? [];
    const ordered = [];

    if (script) {
      ordered.push(script);
    }

    if (more && !newest) {
      if (more.parentNode === children) {
        more.remove();
      }

      pagination.replaceChildren();
      pagination.append(more);
    }

    for (const child of orderedEvents(events, newest)) {
      const node = byId.get(child.id);

      if (node) {
        ordered.push(node);
      }
    }

    if (more && newest) {
      pagination.replaceChildren();
      ordered.push(more);
    }

    reorderNodes(children, ordered);
  });
  row.append(children);
}

function reorderNodes(children, ordered) {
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
}

function currentNodes(children, pagination) {
  const nodes = Array.from(children.children);

  return {
    script: nodes.find((node) => node.dataset?.scriptId),
    byId: new Map(nodes.filter((node) => node.dataset?.eventId).map((node) => [node.dataset.eventId, node])),
    more:
      pagination.children[0] ??
      nodes.find((node) => node.textContent === "Load older events" && !node.dataset?.eventId)
  };
}
