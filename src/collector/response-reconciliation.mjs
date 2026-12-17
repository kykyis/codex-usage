const ATTRIBUTION_WINDOW_MS = 5000;

export function reconcileResponses({ responses, conflicts, legacy, hasLegacy, gaps }) {
  const valid = responses.filter((r) => !conflicts.has(r.id)).map((r) => r.event);
  // A match must be unique in both directions. Preserve legacy timestamps and totals.
  const keys = ["input", "cached", "output", "reasoning"];
  const candidates = legacy.map(() => []);
  const counts = new Map();
  const ordered = [...valid].sort((a, b) => a.timestamp - b.timestamp);
  let first = 0;

  for (let i = 0; i < legacy.length; i++) {
    const event = legacy[i];

    while (first < ordered.length && ordered[first].timestamp < event.timestamp - ATTRIBUTION_WINDOW_MS) {
      first++;
    }

    for (let j = first; j < ordered.length && ordered[j].timestamp <= event.timestamp; j++) {
      const candidate = ordered[j];

      if (!keys.every((k) => candidate.tokens[k] === event.tokens[k])) {
        continue;
      }

      candidates[i].push(candidate);
      counts.set(candidate, (counts.get(candidate) ?? 0) + 1);
    }
  }

  const matched = new Set();
  const selected = hasLegacy
    ? legacy.map((event, i) => {
        const matches = candidates[i];

        if (matches.length === 1 && counts.get(matches[0]) === 1) {
          const candidate = matches[0];

          matched.add(candidate);

          return { ...event, model: candidate.model };
        }

        if (matches.length) {
          gaps++;

          return { ...event, model: undefined };
        }

        return event;
      })
    : valid;

  if (hasLegacy) {
    gaps += valid.length - matched.size;
  }

  return { selected, gaps };
}
