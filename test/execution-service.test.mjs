import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, appendFile, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readExecutionSession } from "../src/collector/execution-reader.mjs";
import { createExecutionService, resolveAgentTarget } from "../src/server/execution-service.mjs";

test("execution service pages selected history and denies unrelated agents", async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "execution-service-"));
  const id = "00000000-0000-0000-0000-000000000001";
  const path = join(root, "rollout-" + id + ".jsonl");
  const service = createExecutionService({
    discover: async function* () {
      yield { root, path };
    },
    state: async () => ({ parents: new Map(), threads: new Map() })
  });

  try {
    await writeFile(
      path,
      [
        { type: "session_meta", payload: { id } },
        {
          type: "response_item",
          payload: { type: "custom_tool_call", name: "exec", call_id: "c", input: "text('ok')" }
        },
        { type: "response_item", payload: { type: "custom_tool_call_output", call_id: "c", output: "ok" } }
      ]
        .map(JSON.stringify)
        .join("\n") + "\n"
    );
    const page = await service.read("events", { limit: 1 }, id);

    assert.equal(page.events[0].title, "Group output");
    assert.equal(page.events[0].output, undefined);
    assert.equal(page.nextBefore, 1);
    const detail = await service.read("detail", { eventId: page.events[0].id, generation: page.generation }, id);

    assert.equal(detail.event.text, "ok");
    assert.equal((await service.read("events", { agentId: "other" }, id)).available, false);
    assert.equal((await service.read("events", { generation: "wrong" }, id)).stale, true);
    await appendFile(
      path,
      JSON.stringify({
        type: "response_item",
        payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "done" }] }
      }) + "\n"
    );
    const updated = await service.read("events", {}, id);

    assert.equal(updated.total, 3);
    assert.equal(updated.events[1].title, "Group output");
    assert.notEqual(updated.generation, page.generation);
    assert.equal(updated.lineage, page.lineage);
    assert.equal((await service.read("events", { before: 1, generation: page.generation }, id)).stale, true);
  } finally {
    service.dispose();
    await rm(root, { recursive: true, force: true });
  }
});

test("JSONL parent metadata discovers a child without SQLite", async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "execution-family-"));
  const id = "00000000-0000-0000-0000-000000000001";
  const child = "00000000-0000-0000-0000-000000000002";
  const paths = [id, child].map((x) => join(root, "rollout-" + x + ".jsonl"));
  const service = createExecutionService({
    discover: async function* () {
      for (const path of paths) {
        yield { root, path };
      }
    },
    state: async () => ({ parents: new Map(), threads: new Map() })
  });

  try {
    await writeFile(paths[0], JSON.stringify({ type: "session_meta", payload: { id } }) + "\n");
    await writeFile(
      paths[1],
      JSON.stringify({
        type: "session_meta",
        payload: { id: child, parent_thread_id: id, agent_path: "/root/child" }
      }) + "\n"
    );
    const result = await service.read("agents", {}, id);

    assert.deepEqual(
      result.agents.map((x) => x.id),
      [id, child]
    );
    assert.equal((await service.read("events", { agentId: child }, id)).available, true);
    await writeFile(
      paths[1],
      JSON.stringify({
        type: "session_meta",
        payload: { id: child, parent_thread_id: "00000000-0000-0000-0000-000000000003" }
      }) + "\n"
    );
    assert.equal((await service.read("events", { agentId: child }, id)).available, false);
  } finally {
    service.dispose();
    await rm(root, { recursive: true, force: true });
  }
});

test("identical duplicate rollouts are not counted twice", async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "execution-duplicates-"));
  const id = "00000000-0000-0000-0000-000000000001";
  const paths = ["a", "b"].map((x) => join(root, "rollout-" + x + "-" + id + ".jsonl"));
  let reads = 0;
  const service = createExecutionService({
    discover: async function* () {
      for (const path of paths) {
        yield { root, path };
      }
    },
    state: async () => ({ parents: new Map(), threads: new Map() }),
    read: async (...args) => {
      reads++;

      return readExecutionSession(...args);
    }
  });

  try {
    const header = JSON.stringify({ type: "session_meta", payload: { id } }) + "\n";
    const call = (input) =>
      JSON.stringify({ type: "response_item", payload: { type: "custom_tool_call", name: "exec", input } }) + "\n";

    for (const path of paths) {
      await writeFile(path, header + call("one"));
    }

    assert.equal((await service.read("events", {}, id)).total, 1);
    const initialReads = reads;

    assert.equal((await service.read("events", {}, id)).total, 1);
    assert.equal(reads, initialReads);
    await writeFile(paths[1], header + call("two"));
    assert.equal((await service.read("events", {}, id)).available, false);
  } finally {
    service.dispose();
    await rm(root, { recursive: true, force: true });
  }
});

test("late append invalidates lineage and old cursors", async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "execution-late-"));
  const id = "00000000-0000-0000-0000-000000000001";
  const path = join(root, "rollout-" + id + ".jsonl");
  const service = createExecutionService({
    discover: async function* () {
      yield { root, path };
    },
    state: async () => ({ parents: new Map(), threads: new Map() })
  });
  const line = (second) =>
    JSON.stringify({
      type: "response_item",
      timestamp: "2026-12-15T00:00:0" + second + "Z",
      payload: { type: "custom_tool_call", name: "exec", input: String(second) }
    }) + "\n";

  try {
    await writeFile(path, JSON.stringify({ type: "session_meta", payload: { id } }) + "\n" + line(2) + line(3));
    const first = await service.read("events", { limit: 1 }, id);

    await appendFile(path, line(1));
    const latest = await service.read("events", { limit: 1 }, id);

    assert.notEqual(latest.lineage, first.lineage);
    assert.equal(latest.nextBefore, 2);
    assert.equal(
      (await service.read("events", { before: first.nextBefore, generation: first.generation }, id)).stale,
      true
    );
    const older = await service.read("events", { before: latest.nextBefore, generation: latest.generation }, id);

    assert.deepEqual(
      [...older.events, ...latest.events].map((e) => e.timestamp),
      [1, 2, 3].map((n) => "2026-12-15T00:00:0" + n + "Z")
    );
  } finally {
    service.dispose();
    await rm(root, { recursive: true, force: true });
  }
});

test("grouped pagination uses full history and bounded child pages", async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "execution-grouped-"));
  const id = "00000000-0000-0000-0000-000000000001";
  const path = join(root, "rollout-" + id + ".jsonl");
  const service = createExecutionService({
    discover: async function* () {
      yield { root, path };
    },
    state: async () => ({ parents: new Map(), threads: new Map() })
  });
  const ts = (n) => new Date(n).toISOString();

  try {
    await writeFile(
      path,
      [
        { type: "session_meta", payload: { id } },
        {
          type: "response_item",
          timestamp: ts(0),
          payload: { type: "custom_tool_call", name: "exec", call_id: "c", input: "text('ok')" }
        },
        {
          type: "event_msg",
          timestamp: ts(20),
          payload: {
            type: "item_completed",
            started_at_ms: 10,
            completed_at_ms: 20,
            item: { type: "CommandExecution", id: "exec-1", aggregated_output: "ok" }
          }
        },
        {
          type: "response_item",
          timestamp: ts(30),
          payload: { type: "custom_tool_call_output", call_id: "c", output: "Script completed" }
        }
      ]
        .map(JSON.stringify)
        .join("\n") + "\n"
    );
    const page = await service.read("events", { view: "grouped", limit: 1 }, id);

    assert.equal(page.total, 1);
    assert.equal(page.events[0].group.childCount, 2);
    const child = await service.read(
      "events",
      { view: "grouped", parentId: page.events[0].id, limit: 1, generation: page.generation },
      id
    );

    assert.equal(child.total, 2);
    assert.equal(child.nextBefore, 1);
    assert.equal(child.events[0].relation, "exact_call");
    assert.equal((await service.read("events", {}, id)).total, 3);
  } finally {
    service.dispose();
    await rm(root, { recursive: true, force: true });
  }
});

test("Execution agent labels prefer named paths and identify explicit guardians", async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "execution-agent-labels-"));
  const ids = Array.from({ length: 6 }, (_, i) => "00000000-0000-0000-0000-00000000000" + i);
  const [id, ledger, coverage, guardian, nickname, unknown] = ids;
  const headers = [
    { id },
    { id: ledger, parent_thread_id: id, agent_path: "/root/ledger", agent_nickname: "Pascal" },
    {
      id: coverage,
      source: {
        subagent: { thread_spawn: { parent_thread_id: id, agent_path: "/root/coverage", agent_nickname: "Aristotle" } }
      }
    },
    { id: guardian, parent_thread_id: id, source: { subagent: { other: "guardian" } } },
    { id: nickname, parent_thread_id: id, agent_nickname: "Darwin" },
    { id: unknown, parent_thread_id: id }
  ];
  const paths = ids.map((x) => join(root, "rollout-" + x + ".jsonl"));
  const service = createExecutionService({
    discover: async function* () {
      for (const path of paths) {
        yield { root, path };
      }
    },
    state: async () => ({ parents: new Map(), threads: new Map() })
  });

  try {
    for (const [i, path] of paths.entries()) {
      await writeFile(path, JSON.stringify({ type: "session_meta", payload: headers[i] }) + "\n");
    }

    assert.deepEqual(
      (await service.read("agents", {}, id)).agents.map((a) => a.role),
      ["Root", "Ledger", "Coverage", "Guardian", "Darwin", "Subagent"]
    );
  } finally {
    service.dispose();
    await rm(root, { recursive: true, force: true });
  }
});

test("target lookup finds older nested shell and rejects stale or missing targets", async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "execution-target-"));
  const id = "00000000-0000-0000-0000-000000000001";
  const path = join(root, "rollout-" + id + ".jsonl");
  const service = createExecutionService({
    discover: async function* () {
      yield { root, path };
    },
    state: async () => ({ parents: new Map(), threads: new Map() })
  });
  const ts = (n) => new Date(n).toISOString();

  try {
    const records = [
      { type: "session_meta", payload: { id } },
      {
        type: "response_item",
        timestamp: ts(0),
        payload: { type: "custom_tool_call", name: "exec", call_id: "c", input: "tools.write_stdin({session_id:123})" }
      },
      {
        type: "event_msg",
        timestamp: ts(20),
        payload: {
          type: "item_completed",
          started_at_ms: 10,
          completed_at_ms: 20,
          item: { type: "CommandExecution", id: "exec-1", process_id: 123, aggregated_output: "ok" }
        }
      },
      {
        type: "response_item",
        timestamp: ts(30),
        payload: { type: "custom_tool_call_output", call_id: "c", output: "Script completed" }
      },
      ...Array.from({ length: 205 }, (_, i) => ({
        type: "response_item",
        timestamp: ts(40 + i),
        payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "later" }] }
      }))
    ];

    await writeFile(path, records.map(JSON.stringify).join("\n") + "\n");
    const all = await service.read("events", { before: 3, limit: 3 }, id);
    const shell = all.events.find((e) => e.kind === "shell");
    const call = all.events.find((e) => e.kind === "call");
    const detail = await service.read("detail", { eventId: call.id, generation: all.generation }, id);

    assert.equal(detail.event.processReferences[0].eventId, shell.id);
    assert.equal(call.processReferences[0].eventId, shell.id);
    assert.equal(shell.processBackReferences[0].eventId, call.id);
    assert.equal(call.arguments, undefined);
    assert.equal(shell.output, undefined);
    const latest = await service.read("events", { view: "grouped", limit: 1 }, id);

    assert.notEqual(latest.events[0].id, call.id);
    const target = await service.read(
      "events",
      { view: "grouped", targetId: shell.id, generation: latest.generation, limit: 1 },
      id
    );

    assert.equal(target.targetParent, call.id);
    assert.equal(target.events[0].id, call.id);
    assert.equal(target.events[0].group.referenceCount, 1, "internal edge counted once before child loading");
    assert.equal(target.events[0].processReferences[0].eventId, shell.id);
    const child = await service.read(
      "events",
      { view: "grouped", parentId: call.id, targetId: shell.id, generation: latest.generation, limit: 1 },
      id
    );

    assert.equal(child.events[0].id, shell.id);
    assert.equal(child.events[0].processBackReferences[0].eventId, call.id);

    for (const key of ["id", "kind", "processId", "exitCode", "hasArguments", "processBackReferences"]) {
      assert.deepEqual(child.events[0][key], shell[key], `projection parity: ${key}`);
    }

    for (const key of ["id", "kind", "hasArguments", "processReferences"]) {
      assert.deepEqual(target.events[0][key], call[key], `projection parity: ${key}`);
    }

    assert.equal(child.events[0].arguments, undefined);
    assert.equal(child.events[0].output, undefined);
    const reverse = await service.read(
      "events",
      { view: "grouped", targetId: call.id, generation: latest.generation, limit: 1 },
      id
    );

    assert.equal(reverse.events[0].id, call.id);
    assert.equal((await service.read("events", { targetId: shell.id, limit: 1 }, id)).events[0].id, shell.id);
    assert.equal((await service.read("events", { targetId: "missing" }, id)).available, false);
    assert.equal((await service.read("events", { targetId: shell.id, generation: "stale" }, id)).stale, true);
  } finally {
    service.dispose();
    await rm(root, { recursive: true, force: true });
  }
});

test("terminal observations survive append and disappear on canonical completion", async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "execution-terminal-"));
  const id = "00000000-0000-0000-0000-000000000001";
  const path = join(root, "rollout-" + id + ".jsonl");
  const make = () =>
    createExecutionService({
      discover: async function* () {
        yield { root, path };
      },
      state: async () => ({ parents: new Map(), threads: new Map() })
    });
  const service = make(),
    cold = make();
  const line = (x) => JSON.stringify(x) + "\n";

  try {
    await writeFile(
      path,
      line({ type: "session_meta", payload: { id } }) +
        line({
          type: "world_state",
          payload: {
            full: true,
            state: {
              command_sessions: { sessions: { 123: { status: "Running" } }, omitted: 2, polling_unavailable: true },
              agents_md: "private"
            }
          }
        })
    );
    const first = await service.read("events", {}, id);

    assert.equal(first.observedSessions[0].status, "Running");
    assert.equal(first.terminalOmitted, 2);
    assert.equal(first.terminalPollingUnavailable, true);
    assert.equal(JSON.stringify(first).includes("private"), false);
    await appendFile(
      path,
      line({
        type: "world_state",
        payload: { full: false, state: { command_sessions: { sessions: { 123: { status: "Exited" } } } } }
      })
    );
    const next = await service.read("events", {}, id);

    assert.equal(next.observedSessions[0].status, "Exited");
    assert.notEqual(next.generation, first.generation);
    assert.deepEqual(next.observedSessions, (await cold.read("events", {}, id)).observedSessions);
    await appendFile(
      path,
      line({
        type: "event_msg",
        payload: {
          type: "item_completed",
          item: { type: "CommandExecution", id: "exec-1", process_id: 123, exit_code: 0 }
        }
      })
    );
    const done = await service.read("events", {}, id);

    assert.deepEqual(done.observedSessions, []);
    assert.equal(done.total, 1);
  } finally {
    service.dispose();
    cold.dispose();
    await rm(root, { recursive: true, force: true });
  }
});

test("agent target resolution uses unique explicit paths, never display labels", () => {
  const a = "00000000-0000-0000-0000-000000000001",
    b = "00000000-0000-0000-0000-000000000002",
    c = "00000000-0000-0000-0000-000000000003";
  const allowed = new Set([a, b]),
    files = new Map([
      [a, []],
      [b, []],
      [c, []]
    ]),
    paths = new Map([
      [a, "/root/luna"],
      [b, "/root/other/luna"],
      [c, "/root/secret"]
    ]);

  assert.equal(resolveAgentTarget(a, allowed, files, paths), a);
  assert.equal(resolveAgentTarget(c, allowed, files, paths), null);
  assert.equal(resolveAgentTarget("luna", allowed, files, paths), null);
  assert.equal(resolveAgentTarget("/root/luna", allowed, files, paths), a);
  assert.equal(resolveAgentTarget("secret", allowed, files, paths), null);
  paths.delete(b);
  assert.equal(resolveAgentTarget("luna", allowed, files, paths), a);
});

test("saved web and agent operations remain accessible in both projections", async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "execution-operations-"));
  const id = "00000000-0000-0000-0000-000000000001",
    child = "00000000-0000-0000-0000-000000000002",
    other = "00000000-0000-0000-0000-000000000003";
  const paths = [id, child, other].map((x) => join(root, "rollout-" + x + ".jsonl"));
  const service = createExecutionService({
    discover: async function* () {
      for (const path of paths) {
        yield { root, path };
      }
    },
    state: async () => ({ parents: new Map(), threads: new Map() })
  });
  const item = (item, n) => ({
    type: "event_msg",
    timestamp: new Date(n).toISOString(),
    payload: { type: "item_completed", item }
  });

  try {
    await writeFile(
      paths[0],
      [
        { type: "session_meta", payload: { id } },
        item(
          {
            type: "Extension",
            kind: "web.search",
            action: { type: "search", query: "example" },
            results: [{ title: "saved result" }]
          },
          1
        ),
        item({ type: "CollabAgentToolCall", tool: "wait", receiver_thread_ids: [child, other, child] }, 2),
        {
          type: "response_item",
          timestamp: new Date(3).toISOString(),
          payload: {
            type: "function_call",
            name: "followup_task",
            arguments: JSON.stringify({ target: "luna", message: "private" })
          }
        }
      ]
        .map(JSON.stringify)
        .join("\n") + "\n"
    );
    await writeFile(
      paths[1],
      JSON.stringify({ type: "session_meta", payload: { id: child, parent_thread_id: id, agent_path: "/root/luna" } }) +
        "\n"
    );
    await writeFile(
      paths[2],
      JSON.stringify({ type: "session_meta", payload: { id: other, agent_path: "/root/other" } }) + "\n"
    );

    for (const view of ["timeline", "grouped"]) {
      const page = await service.read("events", { view }, id);

      assert.equal(page.total, 3);
      const web = page.events.find((e) => e.kind === "web");

      assert.equal(web.output, undefined);
      const detail = async (e) =>
        (await service.read("detail", { eventId: e.id, generation: page.generation }, id)).event;

      assert.match((await detail(web)).text, /saved result/);
      assert.deepEqual((await detail(page.events.find((e) => e.kind === "agent_operation"))).agentTargets, [child]);
      const direct = await detail(page.events.find((e) => e.kind === "call"));

      assert.deepEqual(direct.agentTargets, [child]);
      assert.doesNotMatch(direct.text, /private/);
    }
  } finally {
    service.dispose();
    await rm(root, { recursive: true, force: true });
  }
});

test("many-to-many references survive both projections and bounded cell pages", async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "execution-many-"));
  const id = "00000000-0000-0000-0000-000000000001";
  const path = join(root, "rollout-" + id + ".jsonl");
  const service = createExecutionService({
    discover: async function* () {
      yield { root, path };
    },
    state: async () => ({ parents: new Map(), threads: new Map() })
  });
  const ts = (n) => new Date(n).toISOString();
  const script = (call_id, input, n) => ({
    type: "response_item",
    timestamp: ts(n),
    payload: { type: "custom_tool_call", name: "exec", call_id, input }
  });
  const output = (call_id, n) => ({
    type: "response_item",
    timestamp: ts(n),
    payload: { type: "custom_tool_call_output", call_id, output: "ok" }
  });
  const shell = (process_id, n) => ({
    type: "event_msg",
    timestamp: ts(n),
    payload: {
      type: "item_completed",
      started_at_ms: n - 1,
      completed_at_ms: n,
      item: { type: "CommandExecution", id: "exec-" + process_id, process_id, aggregated_output: "ok" }
    }
  });

  try {
    await writeFile(
      path,
      [
        { type: "session_meta", payload: { id } },
        script(
          "a",
          "tools.write_stdin({session_id:123}); tools.write_stdin({session_id:456}); tools.write_stdin({session_id:123})",
          1
        ),
        shell(123, 2),
        shell(456, 3),
        output("a", 4),
        script("b", "tools.write_stdin({session_id:123})", 5),
        output("b", 6)
      ]
        .map(JSON.stringify)
        .join("\n") + "\n"
    );
    const timeline = await service.read("events", {}, id);
    const calls = timeline.events.filter((e) => e.kind === "call");
    const shells = timeline.events.filter((e) => e.kind === "shell");

    assert.deepEqual(
      calls.map((e) => e.processReferences.length),
      [2, 1]
    );
    assert.deepEqual(
      shells.map((e) => e.processBackReferences.length),
      [2, 1]
    );
    const grouped = await service.read("events", { view: "grouped" }, id);

    for (const event of [...calls, ...shells]) {
      const target = await service.read(
        "events",
        { view: "grouped", targetId: event.id, limit: 1, generation: grouped.generation },
        id
      );
      const page = target.targetParent
        ? await service.read(
            "events",
            {
              view: "grouped",
              parentId: target.targetParent,
              targetId: event.id,
              limit: 1,
              generation: grouped.generation
            },
            id
          )
        : target;

      assert.equal(page.events[0].id, event.id);
      assert.deepEqual(page.events[0].processReferences, event.processReferences);
      assert.deepEqual(page.events[0].processBackReferences, event.processBackReferences);
    }

    assert.equal(grouped.events.find((e) => e.id === calls[0].id).group.referenceCount, 3);
    assert.equal(grouped.events.find((e) => e.id === calls[1].id).group.referenceCount, 1);
  } finally {
    service.dispose();
    await rm(root, { recursive: true, force: true });
  }
});

test("turn projection pages and navigates both ancestor levels", async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "execution-turn-service-"));
  const id = "00000000-0000-0000-0000-000000000001";
  const path = join(root, "rollout-" + id + ".jsonl");
  const service = createExecutionService({
    discover: async function* () {
      yield { root, path };
    },
    state: async () => ({ parents: new Map(), threads: new Map() })
  });
  const ts = (n) => new Date(n).toISOString();
  const meta = { turn_id: "t" };

  try {
    await writeFile(
      path,
      [
        { type: "session_meta", payload: { id } },
        { type: "event_msg", timestamp: ts(0), payload: { type: "task_started", turn_id: "t" } },
        {
          type: "response_item",
          timestamp: ts(1),
          payload: {
            type: "custom_tool_call",
            name: "exec",
            call_id: "c",
            input: "text('ok')",
            internal_chat_message_metadata_passthrough: meta
          }
        },
        {
          type: "event_msg",
          timestamp: ts(20),
          payload: {
            type: "item_completed",
            turn_id: "t",
            started_at_ms: 10,
            completed_at_ms: 20,
            item: { type: "CommandExecution", id: "exec-1", aggregated_output: "ok" }
          }
        },
        {
          type: "response_item",
          timestamp: ts(30),
          payload: {
            type: "custom_tool_call_output",
            call_id: "c",
            output: "Script completed",
            internal_chat_message_metadata_passthrough: meta
          }
        },
        { type: "event_msg", timestamp: ts(40), payload: { type: "task_complete", turn_id: "t", duration_ms: 40 } }
      ]
        .map(JSON.stringify)
        .join("\n") + "\n"
    );
    const timeline = await service.read("events", {}, id);

    assert.equal(timeline.total, 3);
    const shell = timeline.events.find((e) => e.kind === "shell");
    const page = await service.read("events", { view: "turn", targetId: shell.id, limit: 1 }, id);

    assert.equal(page.total, 1);
    assert.equal(page.events[0].kind, "turn");
    assert.equal(page.events[0].status, "completed");
    assert.equal(page.targetParent, page.events[0].id);
    const cell = await service.read(
      "events",
      { view: "turn", parentId: page.targetParent, targetId: shell.id, limit: 1, generation: page.generation },
      id
    );

    assert.equal(cell.events[0].kind, "call");
    assert.equal(cell.targetParent, cell.events[0].id);
    const child = await service.read(
      "events",
      { view: "turn", parentId: cell.targetParent, targetId: shell.id, limit: 1, generation: page.generation },
      id
    );

    assert.equal(child.events[0].id, shell.id);
    assert.equal(child.targetParent, undefined);
    assert.equal(child.total, 2);
    assert.equal((await service.read("events", { view: "grouped" }, id)).total, 1);
  } finally {
    service.dispose();
    await rm(root, { recursive: true, force: true });
  }
});

test("turn lifecycle-only append updates header and preserves source lineage", async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "execution-turn-append-"));
  const id = "00000000-0000-0000-0000-000000000001";
  const path = join(root, "rollout-" + id + ".jsonl");
  const service = createExecutionService({
    discover: async function* () {
      yield { root, path };
    },
    state: async () => ({ parents: new Map(), threads: new Map() })
  });

  try {
    await writeFile(
      path,
      [
        { type: "session_meta", payload: { id } },
        { type: "event_msg", timestamp: "2026-01-01T00:00:00Z", payload: { type: "task_started", turn_id: "t" } },
        {
          type: "response_item",
          timestamp: "2026-01-01T00:00:01Z",
          payload: {
            type: "custom_tool_call",
            name: "exec",
            call_id: "c",
            input: "text('ok')",
            internal_chat_message_metadata_passthrough: { turn_id: "t" }
          }
        }
      ]
        .map(JSON.stringify)
        .join("\n") + "\n"
    );
    const first = await service.read("events", { view: "turn" }, id);

    assert.equal(first.events[0].status, "running");
    await appendFile(
      path,
      JSON.stringify({
        type: "event_msg",
        timestamp: "2026-01-01T00:00:02Z",
        payload: { type: "task_complete", turn_id: "t", duration_ms: 2000 }
      }) + "\n"
    );
    const next = await service.read("events", { view: "turn" }, id);

    assert.equal(next.events[0].id, first.events[0].id);
    assert.equal(next.events[0].status, "completed");
    assert.equal(next.events[0].durationMs, 2000);
    assert.equal(next.sourceLineage, first.sourceLineage);
    assert.notEqual(next.generation, first.generation);
    assert.equal(next.events[0].group.childCount, first.events[0].group.childCount);
    assert.equal(
      (await service.read("events", { view: "turn", parentId: first.events[0].id, generation: first.generation }, id))
        .stale,
      true
    );
  } finally {
    service.dispose();
    await rm(root, { recursive: true, force: true });
  }
});
