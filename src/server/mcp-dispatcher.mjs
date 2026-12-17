import { scopes, periods } from "../shared/usage-config.mjs";
import { ProtocolError } from "./mcp-transport.mjs";
import { uri } from "./ui-resource.mjs";

const tool = {
  name: "usage_probe",
  title: "Usage",
  description: "Open the local integration probe.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true },
  _meta: {
    ui: { resourceUri: uri, visibility: ["app"] },
    "openai/ui": { entrypoints: [{ type: "thread" }] }
  }
};

const statsTool = {
  name: "usage_stats",
  description: "Read local usage statistics",
  inputSchema: {
    type: "object",
    properties: {
      scope: { enum: scopes },
      period: { enum: periods.map((p) => p.label) },
      debug: { type: "boolean" },
      fullReload: { type: "boolean" }
    },
    required: ["scope", "period"],
    additionalProperties: false
  },
  annotations: { readOnlyHint: true },
  _meta: { ui: { visibility: ["app"] } }
};

const executionTools = ["agents", "events", "detail"].map((kind) => ({
  name: "execution_" + kind,
  description: "Read local execution " + kind,
  inputSchema: {
    type: "object",
    properties:
      kind === "agents"
        ? {}
        : {
            agentId: { type: "string" },
            generation: { type: "string" },
            ...(kind === "events"
              ? {
                  before: { type: "integer", minimum: 0 },
                  limit: { type: "integer", minimum: 1, maximum: 200 },
                  view: { type: "string", enum: ["grouped", "timeline", "turn"] },
                  parentId: { type: "string" },
                  targetId: { type: "string" }
                }
              : { eventId: { type: "string" }, offset: { type: "integer", minimum: 0 } })
          },
    required: kind === "detail" ? ["eventId", "generation"] : [],
    additionalProperties: false
  },
  annotations: { readOnlyHint: true },
  _meta: { ui: { visibility: ["app"] } }
}));

function validateExecution(tool, args) {
  if (!object(args)) {
    throw invalid("Invalid arguments");
  }

  const schema = tool.inputSchema;

  for (const key of schema.required) {
    if (!Object.hasOwn(args, key)) {
      throw invalid("Invalid arguments");
    }
  }

  for (const [key, value] of Object.entries(args)) {
    const field = schema.properties[key];

    if (
      !Object.hasOwn(schema.properties, key) ||
      !field ||
      (field.type === "string"
        ? typeof value !== "string" ||
          !value.length ||
          value.length > 256 ||
          (field.enum && !field.enum.includes(value))
        : !Number.isSafeInteger(value) || value < field.minimum || value > (field.maximum ?? Number.MAX_SAFE_INTEGER))
    ) {
      throw invalid("Invalid arguments");
    }
  }
}

const invalid = (message) => new ProtocolError(-32602, message);
const object = (value) => value && typeof value === "object" && !Array.isArray(value);

function threadId(meta) {
  return (
    [meta?.threadId, meta?.thread_id].find(
      (value) => typeof value === "string" && value.length > 0 && value.length <= 256
    ) ?? null
  );
}

function validateStats(args) {
  if (
    !object(args) ||
    Object.keys(args).some((key) => !Object.hasOwn(statsTool.inputSchema.properties, key)) ||
    ["debug", "fullReload"].some((key) => Object.hasOwn(args, key) && typeof args[key] !== "boolean") ||
    !scopes.includes(args.scope) ||
    !statsTool.inputSchema.properties.period.enum.includes(args.period)
  ) {
    throw invalid("Invalid arguments");
  }
}

function response(text, structuredContent) {
  return { content: [{ type: "text", text }], structuredContent };
}

export function createDispatcher({ version, usage, ui, execution }) {
  return async function dispatch(method, params) {
    switch (method) {
      case "initialize":
        return {
          protocolVersion: "2025-11-25",
          capabilities: { tools: {}, resources: {} },
          serverInfo: { name: "codex-usage-probe", version }
        };
      case "ping":
        return {};
      case "tools/list":
        return { tools: [tool, statsTool, ...(execution ? executionTools : [])] };
      case "resources/list":
        return ui.list();
      case "resources/templates/list":
        return { resourceTemplates: [] };
      case "resources/read":
        if (params?.uri !== uri) {
          throw invalid("Unknown resource");
        }

        return ui.read();
      case "tools/call": {
        const activeId = threadId(params?._meta);
        const args = params?.arguments;

        const executionTool = execution && executionTools.find((t) => t.name === params?.name);

        if (executionTool) {
          validateExecution(executionTool, args);

          return response("Local execution", await execution.read(executionTool.name.slice(10), args, activeId));
        }

        if (params?.name === statsTool.name) {
          validateStats(args);

          if (!activeId && args.scope !== "Global") {
            return response("Usage unavailable", { available: false });
          }

          return response("Local usage preview", await usage.read(args, activeId));
        }

        if (params?.name !== tool.name || (args !== undefined && (!object(args) || Object.keys(args).length))) {
          throw invalid("Invalid tool or arguments");
        }

        return response("Integration probe ready.", { ok: true, threadId: activeId });
      }
      default:
        throw new ProtocolError(-32601, "Method not found");
    }
  };
}
