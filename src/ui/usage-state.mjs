// Pure dashboard state; safe to embed in the browser resource.
export function createUsageState() {
  let previous = false;

  function state(kind, message, data) {
    return { kind, message, data, retain: previous };
  }

  return {
    reset() {
      previous = false;

      return state("loading", "Loading…");
    },
    start() {
      return previous ? state("refreshing", "Refreshing…") : state("loading", "Loading…");
    },
    fail(message = "Request failed") {
      return state("error", previous ? message + " · showing previous data" : message);
    },
    receive(message) {
      if (message?.error || message?.result?.isError) {
        return this.fail();
      }

      const data = message?.result?.structuredContent;

      if (data?.available === false) {
        previous = false;

        return state("unavailable", "Usage data unavailable");
      }

      if (invalidUsage(data)) {
        return this.fail("Invalid usage response");
      }

      previous = true;
      const partial = data.coverage?.complete !== true ? " · partial coverage" : "";

      return data.total.total === 0
        ? state("empty", "No recorded usage" + partial, data)
        : state("ready", "Updated" + partial, data);
    }
  };
}

function invalidUsage(data) {
  return (
    data?.available !== true ||
    !Number.isFinite(data.total?.total) ||
    data.total.total < 0 ||
    !Array.isArray(data.buckets) ||
    !data.buckets.length ||
    !Array.isArray(data.agents) ||
    !Array.isArray(data.models)
  );
}
