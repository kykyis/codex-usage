export const executionTools = ["agents", "events", "detail"].map((kind) => ({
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

export function validateExecution(tool, args) {
  if (!object(args)) {
    return false;
  }

  const schema = tool.inputSchema;

  for (const key of schema.required) {
    if (!Object.hasOwn(args, key)) {
      return false;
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
      return false;
    }
  }

  return true;
}

const object = (value) => value && typeof value === "object" && !Array.isArray(value);
