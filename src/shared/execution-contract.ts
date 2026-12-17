/** Wire request contracts. Host thread identity and UI scheduling state are separate. */
export type ExecutionView = "grouped" | "timeline" | "turn";

export type ExecutionAgentsArgs = Readonly<Record<string, never>>;

export interface ExecutionEventsArgs {
  readonly agentId?: string;
  readonly generation?: string;
  readonly before?: number;
  readonly limit?: number;
  readonly view?: ExecutionView;
  readonly parentId?: string;
  readonly targetId?: string;
}

export interface ExecutionDetailArgs {
  readonly agentId?: string;
  readonly generation: string;
  readonly eventId: string;
  readonly offset?: number;
}

export type ExecutionRequest =
  | { readonly kind: "agents"; readonly args: ExecutionAgentsArgs }
  | { readonly kind: "events"; readonly args: ExecutionEventsArgs }
  | { readonly kind: "detail"; readonly args: ExecutionDetailArgs };

export interface ExecutionUnavailable {
  readonly available: false;
  readonly reason?: string;
  readonly stale?: boolean;
}
