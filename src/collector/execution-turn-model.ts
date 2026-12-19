import type { ExecutionEvent } from "./execution-event.js";

export interface TurnBoundary {
  readonly id: string;
  readonly threadId: string;
  readonly turnId: string | null;
  readonly rootTurnId: string | null;
  readonly type: "task_started" | "task_complete" | "turn_aborted";
  readonly timestamp: string | null;
  readonly durationMs: number | null;
  readonly ttftMs: number | null;
  readonly modelContextWindow: number | null;
  readonly hasError: boolean;
}

export type TurnStatus = "unknown" | "aborted" | "failed" | "completed" | "running";

interface TurnMetrics {
  readonly threadId: string;
  readonly turnId: string;
  readonly status: TurnStatus;
  readonly durationMs: number | null;
  readonly durationSource: "explicit" | null;
  readonly ttftMs: number | null;
  readonly modelContextWindow: number | null;
}

export interface TurnLifecycle extends TurnMetrics {
  readonly start: TurnBoundary | null;
  readonly end: TurnBoundary | null;
  readonly conflict: boolean;
}

export interface TurnNode extends TurnMetrics {
  readonly id: string;
  readonly kind: "turn";
  readonly timestamp: string | null;
  readonly ordinal: string | undefined;
}

export type ExecutionNode = ExecutionEvent | TurnNode;

export interface TurnProjection {
  readonly roots: readonly ExecutionNode[];
  readonly turns: ReadonlyMap<string, TurnNode>;
  readonly children: ReadonlyMap<string, readonly ExecutionEvent[]>;
  readonly parents: ReadonlyMap<string, string>;
  readonly cellReferences: ReadonlyMap<string, string>;
}
