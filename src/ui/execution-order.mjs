export function createChildOrder(childOrders) {
  function childNewest(event) {
    if (childOrders.has(event.id)) {
      return childOrders.get(event.id);
    }

    let newest = false;

    try {
      newest =
        localStorage.getItem("codexUsage.executionOrder." + (event.kind === "turn" ? "turn" : "cell")) === "newest";
    } catch {}

    childOrders.set(event.id, newest);

    return newest;
  }
  function setChildNewest(event, newest) {
    childOrders.set(event.id, newest);
    try {
      localStorage.setItem("codexUsage.executionOrder." + (event.kind === "turn" ? "turn" : "cell"), newest ? "newest" : "oldest");
    } catch {}
  }
  return { childNewest, setChildNewest };
}
