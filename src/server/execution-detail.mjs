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
  const { argumentText, text, outputStart } = detailText(event.arguments, output);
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
      ...agentTargetMetadata(event, allowed, files, agentPaths, resolveAgentTarget),
      text: text.slice(start, end),
      argumentLength: argumentText.length,
      outputStart,
      argumentFormat: typeof event.arguments === "string" ? "text" : "json",
      hasOutput: output != null,
      stdoutLength: event.stdoutLength,
      stderrLength: event.stderrLength
    },
    nextOffset: end < text.length ? end : null
  };
}

function detailText(args, output) {
  const argumentText =
    typeof args === "string"
      ? args
      : args == null
        ? ""
        : JSON.stringify(args, null, 2);
  const text = argumentText + (argumentText && output != null ? "\n\n" : "") + (output ?? "");
  return {
    argumentText,
    text,
    outputStart: argumentText.length + (argumentText && output != null ? 2 : 0)
  };
}

function agentTargetMetadata(event, allowed, files, agentPaths, resolveAgentTarget) {
  if (!["agent_operation", "call"].includes(event.kind)) {
    return {};
  }

  if (event.kind === "agent_operation") {
    const targets = new Set(event.arguments?.receiverThreadIds ?? []);

    return {
      agentTargets: [...targets].filter((target) => allowed.has(target) && files.has(target) && Boolean(target))
    };
  }

  if (!isAgentOperation(event) || !["followup_task", "send_message"].includes(classifyTool(event).identity)) {
    return { agentTargets: [] };
  }

  const target = resolveAgentTarget(event.arguments?.target, allowed, files, agentPaths);

  return { agentTargets: target ? [target] : [] };
}
