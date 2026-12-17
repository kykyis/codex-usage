import { classifyTool, isAgentOperation } from "../shared/tool-catalog.mjs";
import { processNavigation } from "../collector/execution-process-references.mjs";

export function executionDetail(snapshot, args, allowed, files, agentPaths, resolveAgentTarget) {
  const event = snapshot.events.find((e) => e.id === args.eventId);

  if (!event) {
    return { available: false };
  }

  snapshot.processNavigation ??= processNavigation(snapshot.events);
  const references = snapshot.processNavigation.get(event.id)?.processReferences;
  const output = event.output;
  const argumentText =
    typeof event.arguments === "string"
      ? event.arguments
      : event.arguments == null
        ? ""
        : JSON.stringify(event.arguments, null, 2);
  const text = argumentText + (argumentText && output != null ? "\n\n" : "") + (output ?? "");
  const start = args.offset ?? 0;
  const limit = 16000;
  let end = Math.min(start + limit, text.length);

  if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) {
    end--;
  }

  if (start > text.length) {
    return { available: false };
  }

  return {
    available: true,
    generation: snapshot.generation,
    event: {
      id: event.id,
      ...(references ? { processReferences: references } : {}),
      ...(event.kind === "agent"
        ? { agentThreadId: event.arguments?.agentThreadId, agentPath: event.arguments?.agentPath }
        : {}),
      ...(["agent_operation", "call"].includes(event.kind)
        ? {
            agentTargets: [
              ...new Set(
                event.kind === "agent_operation"
                  ? (event.arguments?.receiverThreadIds ?? [])
                  : isAgentOperation(event) &&
                      ["followup_task", "send_message"].includes(classifyTool(event).identity)
                    ? [event.arguments?.target]
                    : []
              )
            ]
              .map((target) =>
                event.kind === "agent_operation"
                  ? allowed.has(target) && files.has(target)
                    ? target
                    : null
                  : resolveAgentTarget(target, allowed, files, agentPaths)
              )
              .filter(Boolean)
          }
        : {}),
      text: text.slice(start, end),
      argumentLength: argumentText.length,
      outputStart: argumentText.length + (argumentText && output != null ? 2 : 0),
      argumentFormat: typeof event.arguments === "string" ? "text" : "json",
      hasOutput: output != null,
      stdoutLength: event.stdoutLength,
      stderrLength: event.stderrLength
    },
    nextOffset: end < text.length ? end : null
  };
}
