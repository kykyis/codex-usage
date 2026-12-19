import { codeModeOperation } from "../shared/tool-catalog.mjs";
// Static evidence only. Unsupported JavaScript is deliberately ignored.
import { processId } from "./execution-parser.mjs";

export function staticProcessIds(source) {
  if (typeof source !== "string" || source.length > 32000) {
    return [];
  }

  const tokens = tokenizeVerifiedPrefix(source);

  if (!tokens) {
    return [];
  }

  const ids = new Set();

  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] !== "write_stdin" || tokens[i + 1] !== "(" || tokens[i + 2] !== "{") {
      continue;
    }

    if (tokens[i - 1] !== "." || tokens[i - 2] !== "tools") {
      continue;
    }

    const id = literalProcessId(tokens, i);

    if (id !== null) {
      ids.add(id);
    }
  }

  return [...ids];
}

const processKey = (thread, id) => JSON.stringify([thread, id]);

export function processReferences(events) {
  const shells = new Map(),
    refs = new Map();

  for (const event of events) {
    if (event.kind !== "shell" || event.processId == null) {
      continue;
    }

    const k = processKey(event.threadId, event.processId);

    shells.set(k, shells.has(k) ? null : event);
  }

  for (const event of events) {
    if (event.kind !== "call" || codeModeOperation(event) !== "exec") {
      continue;
    }

    const links = staticProcessIds(event.arguments).flatMap((id) => {
      const target = shells.get(processKey(event.threadId, id));

      return target ? [{ processId: id, eventId: target.id, provenance: "static_literal" }] : [];
    });

    if (links.length) {
      refs.set(event.id, links);
    }
  }

  return refs;
}

export function processNavigation(events) {
  const links = processReferences(events);
  const summaries = new Map();
  const counts = new Map();

  for (const event of events) {
    if (event.kind !== "shell" || event.processId == null) {
      continue;
    }

    const k = processKey(event.threadId, event.processId);

    counts.set(k, (counts.get(k) ?? 0) + 1);
  }

  for (const event of events) {
    if (event.kind !== "call" || codeModeOperation(event) !== "exec") {
      continue;
    }

    const references = links.get(event.id) ?? [];
    const notes = processNotes(event, references, counts);

    if (references.length || notes.length) {
      summaries.set(event.id, { processReferences: references, processNotes: notes });
    }

    for (const ref of references) {
      const summary = summaries.get(ref.eventId) ?? { processBackReferences: [] };

      summary.processBackReferences.push({ eventId: event.id, timestamp: event.timestamp });
      summaries.set(ref.eventId, summary);
    }
  }

  return summaries;
}

function processNotes(event, references, counts) {
  const ids = staticProcessIds(event.arguments);
  const notes = ids
    .filter((id) => !references.some((ref) => ref.processId === id))
    .map(
      (id) =>
        "Process #" +
        id +
        ": " +
        ((counts.get(processKey(event.threadId, id)) ?? 0) > 1
          ? "Ambiguous reference"
          : "Process not found in available history")
    );

  if (!ids.length && typeof event.arguments === "string" && event.arguments.includes("write_stdin")) {
    notes.push("Process reference not established (dynamic ID or unsupported syntax)");
  }

  return notes;
}

function tokenizeVerifiedPrefix(source) {
  // Replace quoted strings with opaque tokens before matching executable syntax.
  const tokens = [];
  const lexer =
    /"(?:\\[^\r\n]|[^"\\\r\n])*"|'(?:\\[^\r\n]|[^'\\\r\n])*'|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|[A-Za-z_$][\w$]*|[0-9]+|\s+|[^\s]/gy;

  while (lexer.lastIndex < source.length) {
    const match = lexer.exec(source);

    if (!match) {
      return null;
    }

    const token = match[0];

    if (/^\s|^\/\/|^\/\*/.test(token)) {
      continue;
    }

    // Keep only the lexically verified prefix before unsupported syntax.
    // Never scan template contents or interpolation as executable calls.
    if (token === "\x60") {
      break;
    }

    if (token === "'" || token === '"' || token === "/" || token === "\\") {
      return null;
    }

    tokens.push(token);
  }

  return tokens;
}

function literalProcessId(tokens, i) {
  let j = i + 3,
    id = null,
    valid = true;
  // Accept only flat literal argument objects, with no spreads or duplicate keys.
  const keys = new Set();

  while (j < tokens.length && tokens[j] !== "}") {
    const key = tokens[j++].replace(/^["']|["']$/g, "");

    if (!/^[A-Za-z_$][\w$]*$/.test(key) || keys.has(key) || tokens[j++] !== ":") {
      valid = false;
      break;
    }

    keys.add(key);
    const value = tokens[j++];

    if (!value || !/^(?:[0-9]+|true|false|null|"[^"]*"|'[^']*')$/.test(value)) {
      valid = false;
      break;
    }

    if (key === "session_id") {
      id = processId(/^[0-9]+$/.test(value) ? Number(value) : value.replace(/^["']|["']$/g, ""));
    }

    if (tokens[j] === ",") {
      j++;
    } else if (tokens[j] !== "}") {
      valid = false;
      break;
    }
  }

  if (valid && id !== null && tokens[j] === "}" && tokens[j + 1] === ")") {
    return id;
  }

  return null;
}
