import { $ } from "./dom.mjs";

export function savedExecutionMode() {
  let mode = "grouped";

  try {
    const saved = localStorage.getItem("codexUsage.executionMode");

    if (["grouped", "timeline", "turn"].includes(saved)) {
      mode = saved;
    }
  } catch {}

  return mode;
}

export function savedExecutionOrder() {
  let newestFirst = true;

  try {
    newestFirst = localStorage.getItem("codexUsage.executionOrder") !== "oldest";
  } catch {}

  return newestFirst;
}

export function captureScrollAnchor(list) {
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

export function renderAgentOptions(agents) {
  const select = $("executionAgent");

  select.replaceChildren();

  for (const agent of agents) {
    const option = document.createElement("option");

    option.value = agent.id;
    option.textContent = agent.role + " · " + agent.id.slice(-8);
    select.append(option);
  }
}

export function bindExecutionControls({
  changeMode,
  closeOutsideMenu,
  render,
  selectAgent,
  changeOrder,
  loadOlder,
  refreshHistory
}) {
  $("executionMode").onchange = changeMode;
  document.addEventListener("click", closeOutsideMenu);
  $("executionFilter").onchange = render;
  $("executionAgent").onchange = () => selectAgent($("executionAgent").value);
  $("executionOrder").onchange = changeOrder;
  $("executionOlderBottom").onclick = $("executionOlder").onclick = loadOlder;
  $("executionRefresh").onclick = refreshHistory;
}
