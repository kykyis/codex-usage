import { projectTurns } from "../collector/execution-turn-projection.mjs";
import { groupExecution } from "../collector/execution-grouping.mjs";
import { isAgentOperation } from "../shared/tool-catalog.mjs";

const hasArguments = (value) => value != null && (typeof value !== "string" || value.length > 0);

function childKinds(events) {
  return [
    ...new Set(
      events.flatMap((child) =>
        child.kind === "call" && isAgentOperation(child) ? ["call", "agent_operation"] : [child.kind]
      )
    )
  ];
}

function referenceCount(events, navigation) {
  const edges = new Set();

  for (const event of events) {
    const links = navigation.get(event.id);

    for (const ref of links?.processReferences ?? []) {
      edges.add(JSON.stringify([event.id, ref.eventId]));
    }

    for (const ref of links?.processBackReferences ?? []) {
      edges.add(JSON.stringify([ref.eventId, event.id]));
    }
  }

  return edges.size;
}

function partitionEvents(events, relations) {
  const children = new Map(),
    roots = [];

  for (const event of events) {
    const parent = relations.get(event.id)?.parentId;

    if (!parent) {
      roots.push(event);
      continue;
    }

    if (!children.has(parent)) {
      children.set(parent, []);
    }

    children.get(parent).push(event);
  }


  return { children, roots };
}

export function executionProjection(snapshot, grouped) {
  if (!grouped) {
    return (snapshot.timeline ??= {
      roots: snapshot.events,
      children: new Map(),
      relations: new Map(),
      groups: new Map(),
      grouped: false
    });
  }

  if (snapshot.grouped) {
    return snapshot.grouped;
  }

  const { groups, relations } = groupExecution(snapshot.events);
  const { children, roots } = partitionEvents(snapshot.events, relations);

  const byId = new Map(snapshot.events.map((event) => [event.id, event]));
  const containers = new Map(
    groups.map((group) => {
      const members = children.get(group.id) ?? [];

      return [
        group.id,
        {
          cellId: group.cellId,
          state: group.state,
          childCount: members.length,
          childKinds: childKinds(members),
          referenceCount: referenceCount([byId.get(group.id), ...members].filter(Boolean), snapshot.processNavigation)
        }
      ];
    })
  );

  return (snapshot.grouped = { roots, children, relations, groups: containers, grouped: true });
}

export function turnProjection(snapshot) {
  if (snapshot.byTurn) {
    return snapshot.byTurn;
  }

  const grouped = executionProjection(snapshot, true);
  const projected = projectTurns(snapshot.events, snapshot.turnBoundaries ?? [], grouped.relations);
  const groups = new Map(),
    relations = new Map();
  const byId = new Map(snapshot.events.map((event) => [event.id, event]));

  for (const [id, parentId] of projected.parents) {
    relations.set(id, { ...grouped.relations.get(id), parentId });
  }

  for (const [id, cellReference] of projected.cellReferences) {
    relations.set(id, { ...relations.get(id), cellReference });
  }

  for (const [id, group] of grouped.groups) {
    const members = projected.children.get(id) ?? [];

    groups.set(id, {
      ...group,
      childCount: members.length,
      childKinds: childKinds(members),
      referenceCount: referenceCount([byId.get(id), ...members].filter(Boolean), snapshot.processNavigation)
    });
  }

  for (const [id] of projected.turns) {
    const members = projected.children.get(id) ?? [];

    groups.set(id, {
      childCount: members.length,
      childKinds: childKinds(members.flatMap((event) => [event, ...(projected.children.get(event.id) ?? [])]))
    });
  }

  return (snapshot.byTurn = {
    roots: projected.roots,
    children: projected.children,
    relations,
    groups,
    grouped: true,
    byTurn: true
  });
}

function eventSummary(record, projection, navigation) {
  const { output, arguments: details, ...event } = record;
  const group = projection.groups.get(event.id);

  return {
    ...event,
    hasArguments: hasArguments(details),
    ...navigation.get(event.id),
    ...projection.relations.get(event.id),
    ...(group ? { group } : {})
  };
}

function resolvePageTarget(projection, targetId, parent) {
  let targetParent = targetId ? projection.relations.get(targetId)?.parentId : undefined;
  let target = targetId ? (parent ? targetId : (targetParent ?? targetId)) : undefined;

  if (projection.byTurn && targetId) {
    target = targetId;

    while (projection.relations.get(target)?.parentId && projection.relations.get(target).parentId !== parent) {
      target = projection.relations.get(target).parentId;
    }

    targetParent = target === targetId ? undefined : target;
  }


  return { target, targetParent };
}

export function projectionPage(projection, args, navigation) {
  const parent = projection.grouped ? args.parentId : undefined;

  if (parent && !projection.groups.has(parent)) {
    return { available: false };
  }

  const source = parent ? (projection.children.get(parent) ?? []) : projection.roots;
  const { target, targetParent } = resolvePageTarget(projection, args.targetId, parent);

  const targetIndex = target ? source.findIndex((event) => event.id === target) : -1;

  if (args.targetId && targetIndex < 0) {
    return { available: false, reason: "Target unavailable" };
  }

  const end = Math.min(args.targetId ? targetIndex + 1 : (args.before ?? source.length), source.length);
  const start = Math.max(0, end - (args.limit ?? 100));

  return {
    available: true,
    events: source.slice(start, end).map((event) => eventSummary(event, projection, navigation)),
    nextBefore: start || null,
    total: source.length,
    ...(projection.grouped && args.targetId ? { targetParent } : {})
  };
}
