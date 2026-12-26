import { bindExecutionControls } from "./execution-controls.mjs";
import { $ } from "./dom.mjs";

export function bindExecutionViewControls({
  setMode,
  setOrder,
  getBefore,
  reset,
  requests,
  refresh,
  navigation,
  rendering,
  render,
  rootRequest,
  selectAgent
}) {
  function changeMode() {
    const mode = $("executionMode").value;

    setMode(mode);

    try {
      localStorage.setItem("codexUsage.executionMode", mode);
    } catch {}

    reset();
    requests.prioritize({ kind: "events" });
    refresh();
  }

  function closeOutsideMenu(event) {
    if (!event.target?.closest?.(".execution-reference-menu")) {
      navigation.close();
    }
  }

  function changeOrder() {
    const newestFirst = $("executionOrder").value === "newest";

    setOrder(newestFirst);

    try {
      localStorage.setItem("codexUsage.executionOrder", newestFirst ? "newest" : "oldest");
    } catch {}

    if (rendering.reorderRoot) {
      rendering.reorderRoot();
    } else {
      render();
    }
  }

  function loadOlder() {
    const before = getBefore();

    if (!rootRequest.begin(before)) {
      return;
    }

    requests.prioritize({ kind: "events", before });
    refresh();
  }

  function refreshHistory() {
    requests.prioritize({ kind: "events" });
    refresh();
  }

  bindExecutionControls({ changeMode, closeOutsideMenu, render, selectAgent, changeOrder, loadOlder, refreshHistory });
}
