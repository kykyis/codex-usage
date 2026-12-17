import { $ } from "./dom.mjs";

export function createRootRenderer(list, renderEvent, render, getState) {
const appendRootPage = (events) => {
const { newestFirst, before } = getState();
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
const reconcileRoot = (previous) => {
const { rows, newestFirst, before } = getState();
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
const reorderRoot = () => {
const { rows, newestFirst, before } = getState();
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
return { appendRootPage, reconcileRoot, reorderRoot };
}
