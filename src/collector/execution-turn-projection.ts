import { orderExecutionEvents } from "./execution-order.js";
import { indexTurns, turnOwnership } from "./execution-turns.js";

import type { ExecutionEvent } from "./execution-event.js";
import type { ExecutionNode, TurnBoundary, TurnNode, TurnProjection } from "./execution-turn-model.js";

const turnKey = (threadId: string, turnId: string) => "turn:" + JSON.stringify([threadId, turnId]);

// Input relations are the existing Code Cell projection, not a new inference.
export function projectTurns(
  events: readonly ExecutionEvent[],
  boundaries: readonly TurnBoundary[],
  cellRelations: ReadonlyMap<string, { readonly parentId?: string | undefined }>
): TurnProjection {
  const index = indexTurns(boundaries);
  const owners = turnOwnership(events, index);
  const turns = createTurnNodes(index),
    children = new Map<string, ExecutionEvent[]>(),
    parents = new Map<string, string>(),
    cellReferences = new Map<string, string>();
  const byId = new Map(events.map((event) => [event.id, event]));
  const roots: ExecutionNode[] = [...turns.values()];

  for (const event of events) {
    const owner = owners.get(event.id);
    const cellId = cellRelations.get(event.id)?.parentId;
    const cell = cellId === undefined ? undefined : byId.get(cellId);
    const sameOwner = sharesCellOwner(cell, event, owner, owners);
    const parent = sameOwner && cell ? cell.id : owner ? turnKey(event.threadId, owner) : null;

    if (cell && !sameOwner) {
      cellReferences.set(event.id, cell.id);
    }

    if (parent) {
      parents.set(event.id, parent);

      const members = children.get(parent);

      if (members) {
        members.push(event);
      } else {
        children.set(parent, [event]);
      }
    } else {
      roots.push(event);
    }
  }

  // Match reader ordering: known timestamps sorted, unknown positions retained.
  roots.sort((a, b) => ordinal(a) - ordinal(b));
  const ordered = orderExecutionEvents(roots, ordinal);

  return { roots: ordered, turns, children, parents, cellReferences };
}

function ordinal(node: ExecutionNode): number {
  return Number(node.kind === "turn" ? (node.ordinal ?? node.id) : node.id);
}

function createTurnNodes(index: ReturnType<typeof indexTurns>): Map<string, TurnNode> {
  const turns = new Map<string, TurnNode>();

  for (const turn of index.values()) {
    if (turn.conflict) {
      continue;
    }

    const id = turnKey(turn.threadId, turn.turnId);
    const node: TurnNode = {
      id,
      kind: "turn",
      threadId: turn.threadId,
      turnId: turn.turnId,
      timestamp: turn.start?.timestamp ?? turn.end?.timestamp ?? null,
      ordinal: turn.start?.id ?? turn.end?.id,
      status: turn.status,
      durationMs: turn.durationMs,
      durationSource: turn.durationSource,
      ttftMs: turn.ttftMs,
      modelContextWindow: turn.modelContextWindow
    };

    turns.set(id, node);
  }

  return turns;
}

function sharesCellOwner(
  cell: ExecutionEvent | undefined,
  event: ExecutionEvent,
  owner: ReturnType<ReturnType<typeof turnOwnership>["get"]>,
  owners: ReturnType<typeof turnOwnership>
): boolean {
  return (
    !!cell &&
    cell.threadId === event.threadId &&
    owners.get(cell.id) === owner &&
    (owner != null || (cell.turnId == null && event.turnId == null))
  );
}
