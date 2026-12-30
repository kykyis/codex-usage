import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, appendFile, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { zstdCompressSync } from "node:zlib";
import { join } from "node:path";
import { readExecutionSession } from "../src/collector/execution-reader.mjs";

test("reads complete records from selected session and rejects wrong identity", async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "execution-"));
  const path = join(root, "rollout-test.jsonl");

  try {
    const records = [
      { type: "session_meta", payload: { id: "root" } },
      {
        type: "response_item",
        timestamp: "2026-12-15T00:00:02Z",
        payload: { type: "custom_tool_call_output", call_id: "c", output: "ok" }
      },
      {
        type: "response_item",
        timestamp: "2026-12-15T00:00:01Z",
        payload: { type: "custom_tool_call", name: "exec", call_id: "c", input: "text('ok')" }
      }
    ];

    await writeFile(path, records.map((x) => JSON.stringify(x)).join("\n") + "\ninvalid\n{");
    const result = await readExecutionSession({ root, path }, "root");

    assert.equal(result.gaps, 1);
    assert.deepEqual(
      result.events.map((x) => x.title),
      ["Grouped tool call", "Group output"]
    );
    assert.equal(result.events[1].relatedEventId, "3");
    await assert.rejects(readExecutionSession({ root, path }, "other"), /identity/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("execution decoded budget rejects oversized history", async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "execution-budget-"));
  const path = join(root, "rollout-test.jsonl");

  try {
    await writeFile(
      path,
      JSON.stringify({ type: "session_meta", payload: { id: "root" } }) +
        "\n" +
        JSON.stringify({ type: "response_item", payload: { type: "custom_tool_call", input: "x".repeat(4096) } }) +
        "\n"
    );
    await assert.rejects(readExecutionSession({ root, path }, "root", undefined, { maxBytes: 1024 }), /limit exceeded/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("compressed execution respects decoded budget", async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "execution-zstd-"));
  const path = join(root, "rollout-test.jsonl.zst");

  try {
    const log =
      JSON.stringify({ type: "session_meta", payload: { id: "root" } }) +
      "\n" +
      JSON.stringify({ type: "response_item", payload: { type: "custom_tool_call", input: "x".repeat(100000) } }) +
      "\n";

    await writeFile(path, zstdCompressSync(log));
    assert.equal((await readExecutionSession({ root, path }, "root")).events.length, 1);
    await assert.rejects(readExecutionSession({ root, path }, "root", undefined, { maxBytes: 1024 }), /limit exceeded/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("append matches cold read including late timestamps and ambiguous call IDs", async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "execution-append-"));
  const path = join(root, "rollout-test.jsonl");
  const line = (type, fields, timestamp) =>
    JSON.stringify({ type: "response_item", timestamp, payload: { type, ...fields } }) + "\n";

  try {
    await writeFile(
      path,
      JSON.stringify({ type: "session_meta", payload: { id: "root" } }) +
        "\n" +
        line(
          "custom_tool_call",
          {
            name: "exec",
            call_id: "c",
            input: "first",
            internal_chat_message_metadata_passthrough: { turn_id: "turn-a" }
          },
          "2026-12-15T00:00:02Z"
        ) +
        line("custom_tool_call_output", { call_id: "c", output: "ok" }, "2026-12-15T00:00:03Z")
    );
    const first = await readExecutionSession({ root, path }, "root");

    await appendFile(
      path,
      line(
        "custom_tool_call",
        {
          name: "exec",
          call_id: "c",
          input: "duplicate",
          internal_chat_message_metadata_passthrough: { turn_id: "turn-b" }
        },
        "2026-12-15T00:00:01Z"
      )
    );
    const incremental = await readExecutionSession({ root, path }, "root", first);
    const cold = await readExecutionSession({ root, path }, "root");

    assert.deepEqual(JSON.parse(JSON.stringify(incremental.events)), JSON.parse(JSON.stringify(cold.events)));
    assert.equal(first.events[1].title, "Group output");
    assert.equal(incremental.events[0].turnId, "turn-b");
    assert.equal(incremental.events[1].turnId, "turn-a");
    assert.equal(incremental.events[2].title, "Tool call output");
    assert.equal(incremental.events[2].relatedEventId, undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("lifecycle-only append preserves execution events and matches cold read", async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "execution-turn-"));
  const path = join(root, "rollout-test.jsonl");
  const line = (type, payload) => JSON.stringify({ type, payload }) + "\n";

  try {
    await writeFile(
      path,
      line("session_meta", { id: "root" }) +
        line("event_msg", { type: "task_started", turn_id: "t" }) +
        line("response_item", { type: "message", role: "user", content: [{ type: "input_text", text: "hello" }] })
    );
    const first = await readExecutionSession({ root, path }, "root");

    await appendFile(
      path,
      line("event_msg", { type: "task_complete", turn_id: "t", duration_ms: 25, last_agent_message: "not retained" })
    );
    const incremental = await readExecutionSession({ root, path }, "root", first);
    const cold = await readExecutionSession({ root, path }, "root");

    assert.equal(first.turnBoundaries.length, 1);
    assert.equal(incremental.turnBoundaries.length, 2);
    assert.equal(incremental.events, first.events);
    assert.deepEqual(incremental.turnBoundaries, cold.turnBoundaries);
    assert.deepEqual(incremental.events, cold.events);
    assert.ok(!JSON.stringify(incremental.turnBoundaries).includes("not retained"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
