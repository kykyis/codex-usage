import { stat } from "node:fs/promises";
import { fileSignature, exceedsExecutionReadLimit } from "./execution-catalog.mjs";

export async function selectExecutionSource(candidates, id, resource, read) {
  let file = candidates[0];
  let reconciled, reconciledSignature;

  // Reconcile only exact normalized prefixes, never combine divergent streams.
  if (candidates.length > 1) {
    const signatures = await Promise.all(
      candidates.map(async (candidate) => fileSignature(candidate, await stat(candidate.path)))
    );
    const key = JSON.stringify(signatures.sort());

    if (resource.duplicate?.key === key && resource.duplicate.id === id) {
      file = candidates.find((candidate) => candidate.path === resource.duplicate.path);
    } else {
      let chosen = null;

      for (const candidate of candidates) {
        const info = await stat(candidate.path);

        if (exceedsExecutionReadLimit(candidate, info)) {
          return { available: false, reason: "Duplicate source exceeds read limit" };
        }

        const current = await read(candidate, id);

        if (fileSignature(candidate, info) !== fileSignature(candidate, await stat(candidate.path))) {
          return { available: false, reason: "Session changed during read" };
        }

        if (chosen) {
          const a = chosen.result,
            b = current;
          const shorter = a.events.length <= b.events.length ? a : b;
          const longer = shorter === a ? b : a;
          const canonical = (event) =>
            JSON.stringify({
              ...event,
              relatedEventId: undefined,
              title: event.kind === "call_output" ? "Tool call output" : event.title
            });

          if (
            a.gaps ||
            b.gaps ||
            ["parentId", "role", "cwd"].some(
              (k) => a.metadata[k] && b.metadata[k] && a.metadata[k] !== b.metadata[k]
            ) ||
            !shorter.events.every((event, i) => canonical(event) === canonical(longer.events[i]))
          ) {
            return { available: false, reason: "Conflicting duplicate sources" };
          }

          if (b.events.length > a.events.length) {
            chosen = { file: candidate, result: b };
          }
        } else {
          chosen = { file: candidate, result: current };
        }
      }

      file = chosen.file;
      const finalSignatures = await Promise.all(
        candidates.map(async (candidate) => fileSignature(candidate, await stat(candidate.path)))
      );

      if (JSON.stringify(finalSignatures.sort()) !== key) {
        return { available: false, reason: "Session changed during read" };
      }

      reconciled = chosen.result;
      reconciledSignature = finalSignatures.find((value) => JSON.parse(value)[0] === file.path);
      resource.duplicate = { key, id, path: file.path };
    }
  }

  return { available: true, file, reconciled, reconciledSignature };
}
