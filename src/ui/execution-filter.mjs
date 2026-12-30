import { isAgentOperation } from "../shared/tool-catalog.mjs";

export function matchesFilter(event, filter, scriptLeaf = false) {
  return Boolean(
    scriptLeaf ||
      !filter ||
      filter === "all" ||
      event.kind === filter ||
      (filter === "agent_operation" && isAgentOperation(event)) ||
      event.group?.childKinds?.includes(filter)
  );
}
