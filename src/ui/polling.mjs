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
  let pending,
    queued = false,
    nextId = 2;
  const ready = () => connected && visible && !suspended;

  function schedule() {
    schedulePolling(timer, clock, ready() && interval && !pending?.timedOut, interval, () => {
      if (!pending) {
        refresh();
      }
    });
  }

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

  function refreshIfNeeded() {
    if (ready() && (interval || queued)) {
      refresh();
    }
  }

  return {
    connect() {
      if (connected) {
        return;
      }

      connected = true;
      schedule();
      refresh();
    },
    setInterval(ms) {
      interval = ms;
      schedule();

      if (ms && ready()) {
        refresh();
      }
    },
    setVisible(value) {
      if (visible === value) {
        return;
      }

      visible = value;
      schedule();

      refreshIfNeeded();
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

      if (pending) {
        pending.timedOut = true;
        onTimeout(pending);
      }

      schedule();

      refreshIfNeeded();
    },
    refresh,
    receive(message) {
      if (!pending || message.id !== pending.id) {
        return;
      }

      const request = pending;

      pending = undefined;
      watchdog.clear();

      if (!suspended) {
        onResult(request, message);
      }

      schedule();

      if (queued && ready()) {
        refresh();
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
