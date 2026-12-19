import type { ExecutionArgs } from "./execution-schema.js";

/** Wire request contracts. Host thread identity and UI scheduling state are separate. */
export type ExecutionAgentsArgs = ExecutionArgs<"agents">;
export type ExecutionEventsArgs = ExecutionArgs<"events">;
export type ExecutionDetailArgs = ExecutionArgs<"detail">;
export type ExecutionView = NonNullable<ExecutionEventsArgs["view"]>;

export type { ExecutionRequest } from "./execution-schema.js";

export interface ExecutionUnavailable {
  readonly available: false;
  readonly reason?: string;
  readonly stale?: boolean;
}
