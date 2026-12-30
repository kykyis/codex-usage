import { extractSessionMetadata } from "./session-metadata.mjs";
import { reconcileResponses } from "./response-reconciliation.mjs";

const CONTEXT_BASELINE_TOKENS = 12000;

export function createSessionParser(createParser, parseResponseUsage, checkpoint) {
  const parse = checkpoint?.parse ?? createParser();
  let { metadata = null, model, gaps = 0, boundary, context = null, hasLegacy = false } = checkpoint ?? {};
  const {
    legacy = [],
    responses = [],
    seen = new Map(),
    turnModels = new Map(),
    conflicts = new Set()
  } = checkpoint ?? {};

  function accept(line) {
    const record = parseSessionRecord(line);

    if (!record) {
      gaps++;

      return;
    }

    const payload = record?.payload;

    acceptMetadata(record, payload);

    if (!acceptOrdinal(record)) {
      return;
    }

    context = updateSessionContext(context, record, payload);

    model = updateTurnModel(model, record, payload, turnModels);

    if (parseResponseUsage && record?.type === "token_usage_record") {
      gaps += acceptResponse(record, payload, { parseResponseUsage, metadata, turnModels, seen, responses, conflicts });
    }

    if (isLegacyUsage(record, payload)) {
      hasLegacy = true;
    }

    gaps += acceptLegacyUsage(parse(line), metadata, model, legacy);
  }

  // Inherited records are not requests made by this thread.
  function acceptOrdinal(record) {
    if (boundary === undefined || record.type === "session_meta") {
      return true;
    }

    if (!Number.isSafeInteger(record.ordinal)) {
      gaps++;

      return false;
    }

    return record.ordinal >= boundary;
  }

  function acceptMetadata(record, payload) {
    if (record?.type === "session_meta" && typeof payload?.id === "string" && metadata === null) {
      metadata = extractSessionMetadata(payload);

      if (Number.isSafeInteger(payload.subagent_history_start_ordinal) && payload.subagent_history_start_ordinal >= 0) {
        boundary = payload.subagent_history_start_ordinal;
      }
    }
  }

  function finish(offset) {
    return finishSession(checkpoint, {
      parse,
      metadata,
      model,
      gaps,
      boundary,
      context,
      hasLegacy,
      legacy,
      responses,
      seen,
      turnModels,
      conflicts,
      offset
    });
  }

  return { accept, finish };
}

function updateTurnModel(model, record, payload, turnModels) {
  if (record.type !== "turn_context") {
    return model;
  }

  const nextModel = typeof payload?.model === "string" ? payload.model : undefined;

  if (nextModel && typeof payload.turn_id === "string") {
    turnModels.set(payload.turn_id, nextModel);
  }

  return nextModel;
}

function updateSessionContext(context, record, payload) {
  if (record.type === "compacted" || (record.type === "event_msg" && payload?.type === "context_compacted")) {
    return null;
  }

  if (isLegacyUsage(record, payload)) {
    return contextUsage(record, payload);
  }

  return context;
}

function contextUsage(record, payload) {
  const used = payload.info.last_token_usage?.total_tokens,
    capacity = payload.info.model_context_window;
  const timestamp = Date.parse(record.timestamp);

  return Number.isSafeInteger(used) &&
    used >= 0 &&
    Number.isSafeInteger(capacity) &&
    capacity > 0 &&
    Number.isFinite(timestamp)
    ? {
        used,
        capacity,
        timestamp,
        percent:
          capacity <= CONTEXT_BASELINE_TOKENS
            ? 100
            : 100 -
              Math.round(
                (100 * Math.max(0, capacity - Math.max(CONTEXT_BASELINE_TOKENS, used))) /
                  (capacity - CONTEXT_BASELINE_TOKENS)
              )
      }
    : null;
}

function isLegacyUsage(record, payload) {
  return record.type === "event_msg" && payload?.type === "token_count" && payload.info != null;
}

function acceptResponse(record, payload, { parseResponseUsage, metadata, turnModels, seen, responses, conflicts }) {
  const response = parseResponseUsage(record);

  if (
    response.kind !== "usage" ||
    !metadata ||
    payload.thread_id !== metadata.id ||
    typeof payload.response_id !== "string" ||
    !payload.response_id
  ) {
    return 1;
  } else {
    const explicit =
      typeof payload.model === "string" && payload.model ? payload.model : turnModels.get(payload.turn_id);
    const event = {
      sessionId: metadata.id,
      timestamp: response.timestamp,
      tokens: response.tokens,
      ...(explicit ? { model: explicit } : {})
    };
    const previous = seen.get(payload.response_id);

    if (!previous) {
      seen.set(payload.response_id, event);
      responses.push({ id: payload.response_id, event });
    } else if (JSON.stringify(previous) !== JSON.stringify(event)) {
      conflicts.add(payload.response_id);

      return 1;
    }
  }

  return 0;
}

function acceptLegacyUsage(result, metadata, model, legacy) {
  if (result.kind === "invalid" || result.kind === "discontinuity") {
    return 1;
  }

  if (result.kind !== "usage") {
    return 0;
  }

  if (!metadata) {
    return 1;
  }

  legacy.push({
    sessionId: metadata.id,
    timestamp: result.timestamp,
    tokens: result.tokens,
    ...(model ? { model } : {})
  });

  return 0;
}

function finishSession(checkpoint, state) {
  if (checkpoint !== undefined) {
    Object.assign(checkpoint, state);
  }

  const { metadata, context, responses, conflicts, legacy, hasLegacy, gaps } = state;
  const result = reconcileResponses({ responses, conflicts, legacy, hasLegacy, gaps });

  return { metadata, context, ...result };
}

function parseSessionRecord(line) {
  try {
    const record = JSON.parse(line);

    return record && typeof record === "object" ? record : null;
  } catch {
    return null;
  }
}
