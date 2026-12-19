import { createExecutionView } from "./execution-view.mjs";
import { $ } from "./dom.mjs";
import { render, clear } from "./renderer.mjs";
import { restorePreference, savePreference } from "./preferences.mjs";
import { createPolling } from "./polling.mjs";
import { createUsageState } from "./usage-state.mjs";

let executionActive = false;
const executionView = createExecutionView(() => refresh(), setExecutionStatus);

function setExecutionStatus(message, kind = "ready") {
  $("executionStatus").textContent = message;

  if (executionActive) {
    $("status").textContent = message;
    $("status").dataset.state = kind;
  }
}
let debug = false;
let forceReload = false;
let lastDebug = null;
let filterRevision = 0;
let displayedData = null;
const usageState = createUsageState();

function applyState(state) {
  const status = $("status");

  status.textContent = state.message;
  status.dataset.state = state.kind;

  if (state.data) {
    try {
      render(state.data);
      displayedData = state.data;
    } catch {
      displayedData = null;
      clear();
      usageState.reset();
      applyState(usageState.fail("Invalid usage response"));

      return;
    }
  } else if (!state.retain) {
    displayedData = null;
    clear();
  }

  if (state.kind === "error" || state.kind === "refreshing") {
    $("warning").hidden = true;
  }
}

const polling = createPolling({
  snapshot() {
    if (executionActive) {
      return executionView.snapshot();
    }

    const args = {
      scope: $("scope").value,
      period: $("period").value,
      filterRevision,
      ...(debug ? { debug: true } : {}),
      ...(forceReload ? { fullReload: true } : {})
    };

    forceReload = false;

    return args;
  },
  send({ id, filterRevision, ...args }) {
    if (args.execution) {
      setExecutionStatus(args.kind === "agents" ? "Loading…" : "Refreshing…", "loading");
      window.parent.postMessage(
        { jsonrpc: "2.0", id, method: "tools/call", params: { name: "execution_" + args.kind, arguments: args.args } },
        "*"
      );

      return;
    }

    applyState(usageState.start());
    window.parent.postMessage(
      { jsonrpc: "2.0", id, method: "tools/call", params: { name: "usage_stats", arguments: args } },
      "*"
    );
  },
  onTimeout(request) {
    if (Boolean(request?.execution) !== executionActive) {
      return;
    }

    if (executionActive) {
      setExecutionStatus("Request timed out", "error");

      return;
    }

    applyState(usageState.fail("Request timed out · reopen panel if needed"));
  },
  onResult(request, message) {
    if (request.execution) {
      if (executionActive) {
        executionView.receive(request, message);
      }

      return;
    }

    if (executionActive) {
      return;
    }

    if (debug && message.result?.structuredContent?.debug) {
      lastDebug = message.result.structuredContent.debug;
      console.log("[Codex Usage]", lastDebug);
    }

    if (request.filterRevision === filterRevision) {
      applyState(usageState.receive(message));
    }
  }
});

function switchView(active) {
  if (executionActive === active) {
    return;
  }

  executionActive = active;
  $("usageView").hidden = active;
  $("executionView").hidden = !active;
  $("usageTab").setAttribute("aria-pressed", String(!active));
  $("executionTab").setAttribute("aria-pressed", String(active));
  filterRevision++;

  if (active) {
    executionView.activate();
    setExecutionStatus("Loading…", "loading");
  } else {
    executionView.deactivate();
    applyState(usageState.start());
  }

  refresh();
}
$("usageTab").onclick = () => switchView(false);
$("executionTab").onclick = () => switchView(true);

function refresh() {
  polling.refresh();
}

window.codexUsage = Object.freeze({
  debug: Object.freeze({
    enable() {
      debug = true;
      refresh();
    },
    disable() {
      debug = false;
      lastDebug = null;
    },
    stats() {
      return lastDebug ? JSON.parse(JSON.stringify(lastDebug)) : null;
    },
    fullReload() {
      debug = true;
      forceReload = true;
      refresh();
    }
  })
});

restorePreference("scope");
restorePreference("period");
restorePreference("chartMode");
$("chartMode").onchange = () => {
  savePreference("chartMode");

  if (displayedData) {
    render(displayedData);
  }
};

$("scope").onchange = $("period").onchange = () => {
  savePreference("scope");
  savePreference("period");
  filterRevision++;
  applyState(usageState.reset());
  refresh();
};

clear();

window.addEventListener("message", (event) => {
  if (event.source !== window.parent || event.data?.jsonrpc !== "2.0") {
    return;
  }

  const message = event.data;

  if (message.id === 1) {
    if (message.error || !message.result) {
      applyState(usageState.fail("Host unavailable"));

      return;
    }

    window.parent.postMessage({ jsonrpc: "2.0", method: "ui/notifications/initialized" }, "*");
    polling.connect();

    return;
  }

  polling.receive(message);
});

const rate = $("refreshRate");

restorePreference("refreshRate", "refresh");

function schedule() {
  const ms = Number(rate.value);

  $("refreshLabel").textContent = ms ? rate.options[rate.selectedIndex].text + " refresh" : "Sleep";
  polling.setInterval(ms);
}

rate.onchange = () => {
  savePreference("refreshRate", "refresh");
  schedule();
};

polling.setVisible(!document.hidden);
schedule();

document.addEventListener("visibilitychange", () => polling.setVisible(!document.hidden));
window.addEventListener("pagehide", () => polling.suspend());
window.addEventListener("pageshow", () => {
  polling.setVisible(!document.hidden);
  polling.resume();
});

window.parent.postMessage(
  {
    jsonrpc: "2.0",
    id: 1,
    method: "ui/initialize",
    params: {
      protocolVersion: "2026-01-26",
      appInfo: { name: "Codex Usage", version: $("version").dataset.version },
      appCapabilities: {}
    }
  },
  "*"
);
