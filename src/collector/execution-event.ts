/** Normalized rollout records. IDs are local to a thread, not globally unique. */
interface EventBase {
  readonly id: string;
  readonly threadId: string;
  readonly timestamp: string | null;
  readonly turnId?: string;
  readonly title: string;
  readonly callId: string | null;
  readonly startedAt: number | null;
  readonly completedAt: number | null;
  readonly durationMs: number | null;
  readonly status: string | null;
  readonly arguments: unknown;
  readonly output: string | null;
  readonly outputChars: number | null;
}

interface CompletedEvent extends EventBase {
  readonly itemId: string | null;
}

export type CellHeader =
  | { readonly state: "running"; readonly cellId: string }
  | { readonly state: "completed" | "failed" | "terminated" | "cancelled" | "timed out"; readonly cellId: null };

export type ExecutionEvent =
  | (EventBase & { readonly kind: "message" | "agent_message" })
  | (EventBase & {
      readonly kind: "call";
      readonly toolName: string | null;
      readonly toolNamespace: string | null;
      readonly toolSource: "custom_tool_call" | "function_call";
      readonly waitCellId?: string | null;
    })
  | (EventBase & {
      readonly kind: "call_output";
      readonly cellHeader: CellHeader | null;
      readonly relatedEventId?: string | undefined;
    })
  | (CompletedEvent & {
      readonly kind: "mcp";
      readonly toolServer: string | null;
      readonly toolName: string | null;
      readonly toolSource: "McpToolCall";
      readonly outputFormat?: "json";
    })
  | (CompletedEvent & {
      readonly kind: "shell";
      readonly processId: string | null;
      readonly exitCode: number | null;
    })
  | (CompletedEvent & {
      readonly kind: "file_change";
      readonly stdoutLength: number | null;
      readonly stderrLength: number | null;
    })
  | (CompletedEvent & { readonly kind: "web"; readonly outputFormat: "json" })
  | (CompletedEvent & { readonly kind: "agent" })
  | (CompletedEvent & {
      readonly kind: "agent_operation";
      readonly toolName: string | null;
      readonly toolSource: "CollabAgentToolCall";
    });
