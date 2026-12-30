function timestamp(record) {
    return record.timestamp === null ? Number.NaN : Date.parse(record.timestamp);
}
// Sort known timestamps without moving unknown timestamp slots.
export function orderExecutionEvents(events, ordinal = (event) => Number(event.id)) {
    const known = events.filter((event) => Number.isFinite(timestamp(event)));
    known.sort((a, b) => timestamp(a) - timestamp(b) || ordinal(a) - ordinal(b));
    let index = 0;
    return events.map((event) => {
        if (!Number.isFinite(timestamp(event))) {
            return event;
        }
        const next = known[index++];
        if (next === undefined) {
            throw new Error("Execution ordering invariant violated");
        }
        return next;
    });
}
//# sourceMappingURL=execution-order.js.map