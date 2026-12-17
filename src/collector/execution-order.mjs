// Sort known timestamps without moving unknown timestamp slots.
/**
 * @template {{ id: string, timestamp: string | null }} T
 * @param {readonly T[]} events
 * @param {(event: T) => number} ordinal
 * @returns {T[]}
 */
export function orderExecutionEvents(events, ordinal = (event) => Number(event.id)) {
  const known = events.filter((event) => Number.isFinite(Date.parse(event.timestamp)));

  known.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || ordinal(a) - ordinal(b));
  let index = 0;

  return events.map((event) => (Number.isFinite(Date.parse(event.timestamp)) ? known[index++] : event));
}
