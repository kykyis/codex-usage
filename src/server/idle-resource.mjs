const DEFAULT_IDLE_TIMEOUT_MS = 300000;

// Process-local lazy resource ownership. Idle time starts after the last operation.
export function createIdleResource(
  factory,
  { idleMs = DEFAULT_IDLE_TIMEOUT_MS, clock = globalThis, now = Date.now } = {}
) {
  let resource, timer, lastCompletion;
  let active = 0,
    generation = 0,
    evictions = 0;

  function cancel() {
    if (timer !== undefined) {
      clock.clearTimeout(timer);
    }

    timer = undefined;
  }

  function arm() {
    cancel();

    if (active || resource === undefined) {
      return;
    }

    timer = clock.setTimeout(() => {
      timer = undefined;

      if (!active && resource !== undefined) {
        resource = undefined;
        evictions++;
      }
    }, idleMs);
    timer?.unref?.();
  }

  return {
    async use(operation) {
      cancel();
      active++;

      try {
        if (resource === undefined) {
          resource = factory();
          generation++;
        }

        return await operation(resource);
      } finally {
        active--;

        if (!active) {
          lastCompletion = now();
          arm();
        }
      }
    },
    diagnostics() {
      return {
        cacheState: active ? "active" : resource === undefined ? "cold" : "warm",
        idleMs: active || lastCompletion === undefined ? 0 : Math.max(0, now() - lastCompletion),
        idleTimeoutMs: idleMs,
        evictions,
        collectorGeneration: generation
      };
    },
    dispose() {
      cancel();

      if (!active) {
        resource = undefined;
      }
    }
  };
}
