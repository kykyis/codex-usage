export function sameEvents(incoming, current) {
  const byId = new Map(current.map((event) => [event.id, event]));

  return incoming.every((event) => JSON.stringify(byId.get(event.id)) === JSON.stringify(event));
}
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
