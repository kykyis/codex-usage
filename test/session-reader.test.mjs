import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, symlink, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discoverSessions } from "../src/collector/session-discovery.mjs";
import { readSession, readSessionLines } from "../src/collector/session-reader.mjs";
import { createTokenParser, parseResponseUsage } from "../dist/src/core/token-parser.js";
test("discovers only rollout files and extracts allowed fields", async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), "usage-test-")));

  try {
    const dir = join(home, "sessions");

    await mkdir(dir);
    const path = join(dir, "rollout-test.jsonl");

    await writeFile(join(home, "auth.json"), "secret");
    await symlink(join(home, "auth.json"), join(dir, "rollout-link.jsonl"));
    await writeFile(
      path,
      [
        { type: "session_meta", payload: { id: "a", cwd: "/project", secret: "discard" } },
        { type: "turn_context", payload: { model: "m" } },
        {
          type: "event_msg",
          timestamp: "2026-12-09T12:00:00Z",
          payload: {
            type: "token_count",
            info: {
              total_token_usage: {
                input_tokens: 10,
                cached_input_tokens: 5,
                output_tokens: 2,
                reasoning_output_tokens: 1
              }
            }
          }
        }
      ]
        .map(JSON.stringify)
        .join("\n") + "\n"
    );
    const files = [];

    for await (const f of discoverSessions(home)) {
      files.push(f);
    }

    assert.equal(files.length, 1);
    const events = [];
    const result = await readSession(files[0], createTokenParser, (e) => events.push(e));

    assert.deepEqual(result.metadata, { id: "a", cwd: "/project" });
    assert.equal(events[0].tokens.total, 12);
    assert.equal(events[0].model, "m");
    assert.equal(result.gaps, 0);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("response attribution preserves cumulative totals and recovers after unmatched records", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "usage-match-")));

  try {
    const path = join(root, "rollout-test.jsonl");
    const usage = (n) => ({
      input_tokens: n,
      cached_input_tokens: 0,
      output_tokens: 0,
      reasoning_output_tokens: 0,
      total_tokens: n
    });
    const response = (id, n, second, model) => ({
      type: "token_usage_record",
      timestamp: "2026-12-09T12:00:" + second + "Z",
      payload: { thread_id: "a", response_id: id, model, usage: usage(n) }
    });
    const count = (n, second) => ({
      type: "event_msg",
      timestamp: "2026-12-09T12:00:" + second + "Z",
      payload: { type: "token_count", info: { total_token_usage: usage(n) } }
    });

    await writeFile(
      path,
      [
        { type: "session_meta", payload: { id: "a" } },
        response("orphan", 99, "00", "wrong"),
        count(10, "01"),
        response("matched", 20, "10", "actual"),
        count(30, "11")
      ]
        .map(JSON.stringify)
        .join("\n") + "\n"
    );
    const events = [];
    const result = await readSession({ root, path }, createTokenParser, (e) => events.push(e), parseResponseUsage);

    assert.equal(
      events.reduce((sum, e) => sum + e.tokens.total, 0),
      30
    );
    assert.equal(events[0].model, undefined);
    assert.equal(events[1].model, "actual");
    assert.ok(result.gaps > 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("isolates malformed and conflicting responses without discarding valid usage", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "usage-isolation-")));

  try {
    const path = join(root, "rollout-test.jsonl");
    const response = (id, n, model) => ({
      type: "token_usage_record",
      timestamp: "2026-12-09T12:00:00Z",
      payload: {
        thread_id: "a",
        response_id: id,
        model,
        usage: { input_tokens: n, cached_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0 }
      }
    });

    await writeFile(
      path,
      [
        { type: "session_meta", payload: { id: "a" } },
        response("good", 10, "m"),
        response("bad", -1, "m"),
        response("conflict", 20, "x"),
        response("conflict", 30, "y"),
        response("other", 40, "n")
      ]
        .map(JSON.stringify)
        .join("\n") + "\n"
    );
    const events = [];
    const result = await readSession({ root, path }, createTokenParser, (e) => events.push(e), parseResponseUsage);

    assert.deepEqual(
      events.map((e) => [e.tokens.total, e.model]),
      [
        [10, "m"],
        [40, "n"]
      ]
    );
    assert.ok(result.gaps >= 2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test("ambiguous response matches preserve totals without guessing a model", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "usage-ambiguous-")));

  try {
    const path = join(root, "rollout-test.jsonl");
    const usage = { input_tokens: 10, cached_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0 };
    const timestamp = "2026-12-09T12:00:00Z";
    const response = (id, model) => ({
      type: "token_usage_record",
      timestamp,
      payload: { thread_id: "a", response_id: id, model, usage }
    });

    await writeFile(
      path,
      [
        { type: "session_meta", payload: { id: "a" } },
        response("one", "x"),
        response("two", "y"),
        { type: "event_msg", timestamp, payload: { type: "token_count", info: { total_token_usage: usage } } }
      ]
        .map(JSON.stringify)
        .join("\n") + "\n"
    );
    const events = [];
    const result = await readSession({ root, path }, createTokenParser, (e) => events.push(e), parseResponseUsage);

    assert.equal(events.length, 1);
    assert.equal(events[0].tokens.total, 10);
    assert.equal(events[0].model, undefined);
    assert.ok(result.gaps > 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("inherited ordinal prefix is not counted and compaction invalidates context", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "usage-inherited-")));

  try {
    const path = join(root, "rollout-test.jsonl");
    const count = (ordinal, n) => ({
      ordinal,
      type: "event_msg",
      timestamp: "2026-12-09T12:00:00Z",
      payload: {
        type: "token_count",
        info: {
          total_token_usage: { input_tokens: n, cached_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0 },
          last_token_usage: { total_tokens: n },
          model_context_window: 100000
        }
      }
    });

    await writeFile(
      path,
      [
        { ordinal: 0, type: "session_meta", payload: { id: "a", subagent_history_start_ordinal: 3 } },
        count(1, 100),
        count(3, 20),
        { ordinal: 4, type: "compacted" }
      ]
        .map(JSON.stringify)
        .join("\n") + "\n"
    );
    const events = [];
    const result = await readSession({ root, path }, createTokenParser, (e) => events.push(e), parseResponseUsage);

    assert.equal(
      events.reduce((n, e) => n + e.tokens.total, 0),
      20
    );
    assert.equal(result.context, null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("header-only read ignores a large incomplete tail and respects its byte budget", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "usage-header-")));

  try {
    const path = join(root, "rollout-test.jsonl");
    const header = JSON.stringify({ type: "session_meta", payload: { id: "a" } });

    await writeFile(path, header + "\n" + "x".repeat(1024 * 1024));
    let bytes = 0;
    const lines = [];

    await readSessionLines(
      { root, path },
      (line) => lines.push(line),
      undefined,
      (n) => (bytes += n),
      { firstLineOnly: true, maxDecodedBytes: 1024 }
    );
    assert.deepEqual(lines, [header]);
    assert.ok(bytes <= 1024);
    await writeFile(path, "x".repeat(2048));
    await assert.rejects(
      readSessionLines(
        { root, path },
        () => assert.fail("Incomplete header"),
        undefined,
        () => {},
        { firstLineOnly: true, maxDecodedBytes: 1024 }
      ),
      /limit exceeded/
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
