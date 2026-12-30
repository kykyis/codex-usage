/**
 * @template {{id: string}} T
 * @param {T[]} incoming
 * @param {T[]} current
 */
export function sameEvents(incoming, current) {
  const byId = new Map(current.map((event) => [event.id, event]));

  return incoming.every((event) => JSON.stringify(byId.get(event.id)) === JSON.stringify(event));
}
/**
 * @template {{id: string}} T
 * @param {T[]} older
 * @param {T[]} newer
 */
export function mergePages(older, newer) {
  const seen = new Set();

  return [...older, ...newer].filter((event) => {
    if (seen.has(event.id)) {
      return false;
    }

    seen.add(event.id);

    return true;
  });
}

/**
 * @template {{id: string, timestamp: string}} T
 * @param {T[]} rows
 * @param {{events: T[], nextBefore: number | null, total?: number}} data
 * @param {number | null | undefined} requestedBefore
 * @param {boolean | string | undefined} sameLineage
 */
export function mergeRootPage(rows, data, requestedBefore, sameLineage) {
  let before;

  if (requestedBefore != null) {
    rows = mergePages(data.events, rows);
  } else if (sameLineage && rows.length) {
    const incoming = new Map(data.events.map((event) => [event.id, event]));
    const overlap = rows.some((event) => incoming.has(event.id));
    const existing = new Set(rows.map((event) => event.id));

    rows = overlap
      ? [
          ...rows.map((event) => incoming.get(event.id) ?? event),
          ...data.events.filter((event) => !existing.has(event.id))
        ]
      : data.events;

    if (overlap && rows.every((event) => Number.isFinite(Date.parse(event.timestamp)))) {
      rows.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || Number(a.id) - Number(b.id));
    }
  } else {
    rows = data.events;
  }

  before = data.nextBefore;

  if (requestedBefore == null && sameLineage && data.total != null) {
    before = Math.max(0, data.total - rows.length) || null;
  }

  return { rows, before };
}

/**
 * @typedef {{kind: "agents" | "events" | "detail", locateTarget?: string, before?: number | null, parentId?: string, targetId?: string, eventId?: string, offset?: number}} ExecutionIntent
 * @typedef {{revision: number, jumpSerial: number, agentId: string | undefined, grouped: boolean, mode: string, generation: string | undefined}} ExecutionContext
 */

/**
 * @param {ExecutionIntent} next
 * @param {ExecutionContext} context
 */
export function executionRequest(next, { revision, jumpSerial, agentId, grouped, mode, generation }) {
  const { kind, locateTarget, ...args } = next;

  return {
    execution: true,
    revision,
    kind,
    locateTarget,
    jumpSerial,
    args:
      kind === "agents"
        ? {}
        : {
            ...args,
            ...(agentId ? { agentId } : {}),
            ...(kind === "events" && grouped ? { view: mode } : {}),
            ...(generation && (kind === "detail" || args.before != null || args.parentId || args.targetId)
              ? { generation }
              : {})
          }
  };
}

/**
 * @template T
 * @param {T[]} events
 * @param {boolean} newestFirst
 */
export function orderedEvents(events, newestFirst) {
  return newestFirst ? [...events].reverse() : events;
}

/**
 * @template {{text?: string}} T
 * @param {{text?: string} | undefined} previous
 * @param {number | undefined} offset
 * @param {{event: T, nextOffset?: number | null}} data
 */
export function mergeDetail(previous, offset, data) {
  const event = data.event;
  const prefix = offset ? (previous?.text ?? "") : "";

  return { ...event, text: prefix + (event.text ?? ""), nextOffset: data.nextOffset };
}

/**
 * @param {string} kind
 * @param {number | null | undefined} before
 * @param {number | null | undefined} nextBefore
 */
export function stalledCursor(kind, before, nextBefore) {
  return kind === "events" && before != null && nextBefore != null && nextBefore >= before;
}

export function createRequestQueue() {
  /** @type {ExecutionIntent | undefined} */
  let priority;
  /** @type {ExecutionIntent[]} */
  const queued = [];

  return {
    /** @param {ExecutionIntent} intent */
    prioritize(intent) {
      priority = intent;
    },
    /** @param {ExecutionIntent} intent */
    enqueue(intent) {
      queued.push(intent);
    },
    clearPriority() {
      priority = undefined;
    },
    clearQueued() {
      queued.length = 0;
    },
    hasPending() {
      return !!priority || queued.length > 0;
    },
    hasQueued() {
      return queued.length > 0;
    },
    /** @returns {ExecutionIntent} */
    take() {
      const next = priority ?? queued.shift() ?? { kind: "events" };

      priority = undefined;

      return next;
    }
  };
}

/**
 * @param {{sameLineage: boolean, sameGeneration: boolean, before: number | null | undefined, locating: boolean, hasTerminalDiagnostics: boolean, canAppend: boolean, canReconcile: boolean}} state
 * @returns {"append" | "reconcile" | "replace"}
 */
export function rootRenderStrategy(state) {
  if (state.before != null && state.sameGeneration && state.canAppend) {
    return "append";
  }

  if (
    state.sameLineage &&
    state.sameGeneration &&
    state.before == null &&
    !state.locating &&
    !state.hasTerminalDiagnostics &&
    state.canReconcile
  ) {
    return "reconcile";
  }

  return "replace";
}

export function createPageRestoration() {
  let rootCount = 0;
  /** @type {Map<string, number>} */
  const childCounts = new Map();

  return {
    /** @param {number} count
     * @param {Map<string, {events: unknown[]}>} pages */
    remember(count, pages) {
      rootCount = Math.max(rootCount, count);

      for (const [id, page] of pages) {
        childCounts.set(id, Math.max(childCounts.get(id) ?? 0, page.events.length));
      }
    },
    clear() {
      rootCount = 0;
      childCounts.clear();
    },
    /** @param {boolean} grouped
     * @param {number | null | undefined} before
     * @param {number} count */
    needsRoot(grouped, before, count) {
      if (grouped && before != null && count < rootCount) {
        return true;
      }

      rootCount = 0;

      return false;
    },
    /** @param {string} id
     * @param {number | null | undefined} before
     * @param {number} count */
    needsChild(id, before, count) {
      if (before != null && count < (childCounts.get(id) ?? 0)) {
        return true;
      }

      childCounts.delete(id);

      return false;
    }
  };
}

export function createJumpState() {
  /** @type {string | undefined} */
  let target;
  let cell = false;
  let serial = 0;
  let recovery = 0;

  return {
    get target() {
      return target;
    },
    get cell() {
      return cell;
    },
    get serial() {
      return serial;
    },
    /** @param {string} id
     * @param {boolean} toCell */
    start(id, toCell) {
      serial++;
      recovery = 0;
      cell = toCell;
      target = id;
    },
    invalidate() {
      serial++;
      target = undefined;
    },
    clear() {
      target = undefined;
    },
    retry() {
      return recovery++ === 0;
    }
  };
}

export function createDetailState() {
  /** @type {Map<string, {text?: string}>} */
  const details = new Map();
  /** @type {Map<string, number>} */
  const failed = new Map();
  /** @type {Set<string>} */
  const pending = new Set();

  return {
    details,
    failed,
    /** @param {string} id */
    begin(id) {
      if (pending.has(id)) {
        return false;
      }

      failed.delete(id);
      pending.add(id);

      return true;
    },
    /** @param {string} id */
    needsLoad(id) {
      return !details.has(id) && !failed.has(id) && !pending.has(id);
    },
    /** @param {string} id */
    complete(id) {
      pending.delete(id);
    },
    /** @param {string} id
     * @param {number} offset */
    fail(id, offset) {
      failed.set(id, offset);
    },
    /** @param {number | undefined} offset
     * @param {{event: {id: string, text?: string}, nextOffset?: number | null}} data */
    accept(offset, data) {
      const id = data.event.id;

      failed.delete(id);
      details.set(id, mergeDetail(details.get(id), offset, data));
    },
    clearPending() {
      pending.clear();
    },
    clearCache() {
      details.clear();
      failed.clear();
    }
  };
}

/** @template {{id: string}} T */
export function createChildPageState() {
  /** @type {Map<string, {events: T[], before: number | null}>} */
  const pages = new Map();
  /** @type {Set<string>} */
  const pending = new Set();

  return {
    pages,
    /** @param {string} id */
    begin(id) {
      if (pending.has(id)) {
        return false;
      }

      pending.add(id);

      return true;
    },
    /** @param {string} id */
    complete(id) {
      pending.delete(id);
    },
    /** @param {string} id
     * @param {number | null | undefined} before
     * @param {{events: T[], nextBefore: number | null}} data */
    accept(id, before, data) {
      const old = pages.get(id);
      const page = {
        events: mergePages(data.events, before != null ? (old?.events ?? []) : []),
        before: data.nextBefore
      };

      pages.set(id, page);

      return page;
    },
    clearPending() {
      pending.clear();
    },
    clear() {
      pages.clear();
      pending.clear();
    }
  };
}

export function createRootPageRequest() {
  /** @type {number | undefined} */
  let pending;

  return {
    /** @param {number | null | undefined} before */
    begin(before) {
      if (before == null || pending === before) {
        return false;
      }

      pending = before;

      return true;
    },
    /** @param {number | null | undefined} before */
    complete(before) {
      if (before != null && pending === before) {
        pending = undefined;
      }
    },
    clear() {
      pending = undefined;
    }
  };
}
