const DEFAULT_REQUEST_TIMEOUT_MS = 30000;

// Browser-safe controller; embedded in the MCP HTML without external scripts.
export function createPolling({
  send,
  snapshot,
  onTimeout,
  onResult,
  clock = globalThis,
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS
}) {
  let connected = false,
    visible = true,
    suspended = false,
    interval = 0;
  const timer = createTimerSlot(clock, "clearInterval");
  const watchdog = createTimerSlot(clock, "clearTimeout");
  const ready = () => connected && visible && !suspended;
  const requests = createPollingRequests({ send, snapshot, onTimeout, clock, timeoutMs, watchdog, timer, ready });

  function schedule() {
    schedulePolling(timer, clock, ready() && interval && !requests.pending?.timedOut, interval, () => {
      if (!requests.pending) {
        requests.refresh();
      }
    });
  }

  return {
    connect() {
      if (connected) {
        return;
      }

      connected = true;
      schedule();
      requests.refresh();
    },
    setInterval(ms) {
      interval = ms;
      schedule();

      if (ms && ready()) {
        requests.refresh();
      }
    },
    setVisible(value) {
      if (visible === value) {
        return;
      }

      visible = value;
      schedule();

      refreshPollingIfNeeded(ready(), interval, requests);
    },
    suspend() {
      suspended = true;
      timer.clear();
      watchdog.clear();
    },
    resume() {
      if (!suspended) {
        return;
      }

      suspended = false;

      requests.timeoutPending();

      schedule();

      refreshPollingIfNeeded(ready(), interval, requests);
    },
    refresh: requests.refresh,
    receive(message) {
      const request = requests.complete(message.id);

      if (!request) {
        return;
      }

      if (!suspended) {
        onResult(request, message);
      }

      schedule();

      if (requests.queued && ready()) {
        requests.refresh();
      }
    }
  };
}

function createTimerSlot(clock, clearMethod) {
  let handle;

  return {
    set(value) {
      handle = value;
    },
    clear() {
      if (handle !== undefined) {
        clock[clearMethod](handle);
      }

      handle = undefined;
    }
  };
}

function schedulePolling(timer, clock, enabled, interval, tick) {
  timer.clear();

  if (enabled) {
    timer.set(clock.setInterval(tick, interval));
  }
}

function createPollingRequests({ send, snapshot, onTimeout, clock, timeoutMs, watchdog, timer, ready }) {
  let pending,
    queued = false,
    nextId = 2;

  function refresh() {
    queued = true;

    if (!ready() || pending) {
      return;
    }

    queued = false;
    const request = { id: nextId++, ...snapshot() };

    pending = request;
    watchdog.set(
      clock.setTimeout(() => {
        request.timedOut = true;
        timer.clear();
        onTimeout(pending);
      }, timeoutMs)
    );
    send(request);
  }

  return {
    get pending() {
      return pending;
    },
    get queued() {
      return queued;
    },
    refresh,
    timeoutPending() {
      if (pending) {
        pending.timedOut = true;
        onTimeout(pending);
      }
    },
    complete(id) {
      if (!pending || id !== pending.id) {
        return;
      }

      const request = pending;

      pending = undefined;
      watchdog.clear();

      return request;
    }
  };
}

function refreshPollingIfNeeded(ready, interval, requests) {
  if (ready && (interval || requests.queued)) {
    requests.refresh();
  }
}
