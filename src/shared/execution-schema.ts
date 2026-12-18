type StringField = { readonly type: "string"; readonly enum?: readonly string[] };
type IntegerField = { readonly type: "integer"; readonly minimum: number; readonly maximum?: number };
type Field = StringField | IntegerField;

function defineSchema<const P extends Record<string, Field>, const R extends readonly (keyof P & string)[]>(
  properties: P,
  required: R
) {
  return { properties, required };
}

const common = {
  agentId: { type: "string" },
  generation: { type: "string" }
} as const;

export const executionSchemas = {
  agents: defineSchema({}, []),
  events: defineSchema(
    {
      ...common,
      before: { type: "integer", minimum: 0 },
      limit: { type: "integer", minimum: 1, maximum: 200 },
      view: { type: "string", enum: ["grouped", "timeline", "turn"] },
      parentId: { type: "string" },
      targetId: { type: "string" }
    },
    []
  ),
  detail: defineSchema(
    {
      ...common,
      eventId: { type: "string" },
      offset: { type: "integer", minimum: 0 }
    },
    ["eventId", "generation"]
  )
} as const satisfies Record<string, { properties: Record<string, Field>; required: readonly string[] }>;

export type ExecutionKind = keyof typeof executionSchemas;

type FieldValue<F> = F extends { readonly enum: readonly (infer V)[] } ? V : F extends IntegerField ? number : string;

type SchemaArgs<S extends { properties: object; required: readonly string[] }> = {
  readonly [K in keyof S["properties"] as K extends S["required"][number] ? K : never]: FieldValue<S["properties"][K]>;
} & {
  readonly [K in keyof S["properties"] as K extends S["required"][number] ? never : K]?: FieldValue<S["properties"][K]>;
};

export type ExecutionArgs<K extends ExecutionKind> = K extends "agents"
  ? Readonly<Record<string, never>>
  : SchemaArgs<(typeof executionSchemas)[K]>;

export type ExecutionRequest = {
  [K in ExecutionKind]: { readonly kind: K; readonly args: ExecutionArgs<K> };
}[ExecutionKind];

const kinds = Object.keys(executionSchemas) as ExecutionKind[];

export const executionTools = kinds.map((kind) => ({
  name: `execution_${kind}` as const,
  description: "Read local execution " + kind,
  inputSchema: {
    type: "object",
    ...executionSchemas[kind],
    additionalProperties: false
  },
  annotations: { readOnlyHint: true },
  _meta: { ui: { visibility: ["app"] } }
}));

function validField(field: Field, value: unknown): boolean {
  if (field.type === "string") {
    return (
      typeof value === "string" &&
      value.length > 0 &&
      value.length <= 256 &&
      (!field.enum || field.enum.includes(value))
    );
  }

  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= field.minimum &&
    value <= (field.maximum ?? Number.MAX_SAFE_INTEGER)
  );
}

export function validateExecution(tool: (typeof executionTools)[number], args: unknown): boolean {
  if (!args || typeof args !== "object" || Array.isArray(args)) {
    return false;
  }

  const schema = tool.inputSchema;
  const properties: Readonly<Record<string, Field>> = schema.properties;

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
export function decodeExecutionRequest(name: unknown, args: unknown): ExecutionRequest | null {
  const tool = executionTools.find((entry) => entry.name === name);

  if (!tool || !validateExecution(tool, args)) {
    return null;
  }

  // The schema validation above establishes the field types and required keys.
  switch (tool.name) {
    case "execution_agents":
      return { kind: "agents", args: args as ExecutionArgs<"agents"> };
    case "execution_events":
      return { kind: "events", args: args as ExecutionArgs<"events"> };
    case "execution_detail":
      return { kind: "detail", args: args as ExecutionArgs<"detail"> };
    default: {
      const exhaustive: never = tool.name;

      return exhaustive;
    }
  }
}
