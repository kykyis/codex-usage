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
  let timer,
    watchdog,
    pending,
    queued = false,
    nextId = 2;
  const ready = () => connected && visible && !suspended;

  function stop() {
    if (timer !== undefined) {
      clock.clearInterval(timer);
    }

    timer = undefined;
  }

  function stopWatchdog() {
    if (watchdog !== undefined) {
      clock.clearTimeout(watchdog);
    }

    watchdog = undefined;
  }

  function schedule() {
    stop();

    if (ready() && interval && !pending?.timedOut) {
      timer = clock.setInterval(() => {
        if (!pending) {
          refresh();
        }
      }, interval);
    }
  }
  function refresh() {
    queued = true;

    if (!ready() || pending) {
      return;
    }

    queued = false;
    const request = { id: nextId++, ...snapshot() };

    pending = request;
    watchdog = clock.setTimeout(() => {
      request.timedOut = true;
      stop();
      onTimeout(pending);
    }, timeoutMs);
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
      stop();
      stopWatchdog();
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
      stopWatchdog();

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
