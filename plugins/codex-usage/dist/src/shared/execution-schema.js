function defineSchema(properties, required) {
    return { properties, required };
}
const common = {
    agentId: { type: "string" },
    generation: { type: "string" }
};
export const executionSchemas = {
    agents: defineSchema({}, []),
    events: defineSchema({
        ...common,
        before: { type: "integer", minimum: 0 },
        limit: { type: "integer", minimum: 1, maximum: 200 },
        view: { type: "string", enum: ["grouped", "timeline", "turn"] },
        parentId: { type: "string" },
        targetId: { type: "string" }
    }, []),
    detail: defineSchema({
        ...common,
        eventId: { type: "string" },
        offset: { type: "integer", minimum: 0 }
    }, ["eventId", "generation"])
};
const kinds = Object.keys(executionSchemas);
export const executionTools = kinds.map((kind) => ({
    name: `execution_${kind}`,
    description: "Read local execution " + kind,
    inputSchema: {
        type: "object",
        ...executionSchemas[kind],
        additionalProperties: false
    },
    annotations: { readOnlyHint: true },
    _meta: { ui: { visibility: ["app"] } }
}));
function validField(field, value) {
    if (field.type === "string") {
        return (typeof value === "string" &&
            value.length > 0 &&
            value.length <= 256 &&
            (!field.enum || field.enum.includes(value)));
    }
    return (typeof value === "number" &&
        Number.isSafeInteger(value) &&
        value >= field.minimum &&
        value <= (field.maximum ?? Number.MAX_SAFE_INTEGER));
}
export function validateExecution(tool, args) {
    if (!args || typeof args !== "object" || Array.isArray(args)) {
        return false;
    }
    const schema = tool.inputSchema;
    const properties = schema.properties;
    for (const key of schema.required) {
        if (!Object.hasOwn(args, key)) {
            return false;
        }
    }
    for (const [key, value] of Object.entries(args)) {
        const field = properties[key];
        if (!Object.hasOwn(properties, key) || !field || !validField(field, value)) {
            return false;
        }
    }
    return true;
}
/** Decode only known, validated wire requests. Authorization remains in the service. */
export function decodeExecutionRequest(name, args) {
    const tool = executionTools.find((entry) => entry.name === name);
    if (!tool || !validateExecution(tool, args)) {
        return null;
    }
    // The schema validation above establishes the field types and required keys.
    switch (tool.name) {
        case "execution_agents":
            return { kind: "agents", args: args };
        case "execution_events":
            return { kind: "events", args: args };
        case "execution_detail":
            return { kind: "detail", args: args };
        default: {
            const exhaustive = tool.name;
            return exhaustive;
        }
    }
}
//# sourceMappingURL=execution-schema.js.map