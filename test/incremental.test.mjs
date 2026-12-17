import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, appendFile, rename, rm } from "node:fs/promises";
import { readSession } from "../src/collector/session-reader.mjs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collectUsage } from "../src/collector/usage-pipeline.mjs";
import { createIncrementalCollector } from "../src/collector/incremental-collector.mjs";
import { queryUsage } from "../src/server/usage-query.mjs";
test("incremental collector matches full scan across append, archive, rewrite and deletion", async () => {
  const home = await mkdtemp(join(tmpdir(), "usage-inc-"));

  try {
    await mkdir(join(home, "sessions"));
    await mkdir(join(home, "archived_sessions"));
    const p = join(home, "sessions", "rollout-a.jsonl"),
      q = join(home, "archived_sessions", "rollout-a.jsonl");
    const line = (x) => JSON.stringify(x) + "\n";
    const meta = line({ type: "session_meta", payload: { id: "a", source: "cli" } });
    const token = (n) =>
      line({
        type: "event_msg",
        timestamp: "2026-12-09T12:00:00Z",
        payload: {
          type: "token_count",
          info: {
            total_token_usage: { input_tokens: n, cached_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0 }
          }
        }
      });
    const c = createIncrementalCollector(home);
    const check = async () => {
      const args = { scope: "Global", period: "All time" };
      const now = Date.parse("2026-12-10");

      assert.deepEqual(queryUsage(await c.collect(), args, now), queryUsage(await collectUsage(home), args, now));
    };

    await writeFile(p, meta + token(10));
    await check();
    await check();
    assert.equal(c.metrics.hits, 1);
    await appendFile(p, token(20));
    await check();
    assert.equal(c.metrics.appendReads, 1);
    await rename(p, q);
    await check();
    await writeFile(q, meta + token(5));
    await check();
    await rm(q);
    await check();
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("partial records, concurrent collection, truncation and replacement preserve exact usage", async () => {
  const home = await mkdtemp(join(tmpdir(), "usage-races-"));

  try {
    await mkdir(join(home, "sessions"));
    const p = join(home, "sessions", "rollout-a.jsonl");
    const meta = JSON.stringify({ type: "session_meta", payload: { id: "a" } }) + "\n";
    const token = (n) =>
      JSON.stringify({
        type: "event_msg",
        timestamp: "2026-12-09T12:00:00Z",
        payload: {
          type: "token_count",
          info: {
            total_token_usage: { input_tokens: n, cached_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0 }
          }
        }
      });
    const c = createIncrementalCollector(home);
    const sum = (s) => s.events.reduce((n, e) => n + e.tokens.total, 0);
    const check = async (expected) => {
      const a = await c.collect(),
        b = await collectUsage(home);

      assert.equal(sum(a), expected);
      assert.equal(sum(b), expected);
      assert.deepEqual(a.events, b.events);
      assert.deepEqual(a.coverage, b.coverage);
    };

    await writeFile(p, meta + token(10) + "\n" + token(20).slice(0, 30));
    await check(10);
    await appendFile(p, token(20).slice(30));
    await check(10);
    await appendFile(p, "\n");
    await check(20);
    await appendFile(p, token(30) + "\n");
    const before = c.metrics.scans;
    const a = c.collect(),
      b = c.collect();

    assert.equal(a, b);
    assert.equal(sum(await a), 30);
    assert.equal(c.metrics.scans, before + 1);
    await check(30);
    await writeFile(p, meta + token(5) + "\n");
    await check(5);
    await writeFile(p, meta + token(7) + "\n" + token(15) + "\n");
    await check(15);
    const replacement = join(home, "replacement");

    await writeFile(replacement, meta + token(9) + "\n");
    await rename(replacement, p);
    await check(9);
    await rm(p);
    await check(0);
    assert.equal(c.diagnostics().cachedFiles, 0);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
test("long unterminated tail spanning read blocks is deferred until newline", async () => {
  const home = await mkdtemp(join(tmpdir(), "usage-tail-"));

  try {
    await mkdir(join(home, "sessions"));
    const p = join(home, "sessions", "rollout-a.jsonl");
    const meta = JSON.stringify({ type: "session_meta", payload: { id: "a" } }) + "\n";
    const record = JSON.stringify({
      type: "event_msg",
      timestamp: "2026-12-09T12:00:00Z",
      padding: "x".repeat(150000),
      payload: {
        type: "token_count",
        info: {
          total_token_usage: { input_tokens: 42, cached_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0 }
        }
      }
    });
    const c = createIncrementalCollector(home);

    await writeFile(p, meta + record);
    assert.equal((await c.collect()).events.length, 0);
    assert.equal((await collectUsage(home)).events.length, 0);
    await appendFile(p, "\n");
    assert.deepEqual(
      (await c.collect()).events.map((e) => e.tokens.total),
      [42]
    );
    assert.deepEqual(
      (await c.collect()).events.map((e) => e.tokens.total),
      [42]
    );
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("mutation during read retries from scratch; repeated failures evict cache and recover", async () => {
  const home = await mkdtemp(join(tmpdir(), "usage-mutation-"));

  try {
    await mkdir(join(home, "sessions"));
    const p = join(home, "sessions", "rollout-a.jsonl");
    const meta = JSON.stringify({ type: "session_meta", payload: { id: "a" } }) + "\n";
    const token = (n) =>
      JSON.stringify({
        type: "event_msg",
        timestamp: "2026-12-09T12:00:00Z",
        payload: {
          type: "token_count",
          info: {
            total_token_usage: { input_tokens: n, cached_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0 }
          }
        }
      }) + "\n";
    let mode = "normal",
      calls = 0;
    const c = createIncrementalCollector(home, {
      read: async (...args) => {
        calls++;
        const result = await readSession(...args);

        if (mode === "append") {
          mode = "normal";
          await appendFile(p, token(30));
        } else if (mode === "fail") {
          throw Error("Injected read failure");
        }

        return result;
      }
    });
    const sum = (s) => s.events.reduce((n, e) => n + e.tokens.total, 0);

    await writeFile(p, meta + token(10));
    assert.equal(sum(await c.collect()), 10);
    await appendFile(p, token(20));
    mode = "append";
    calls = 0;
    assert.equal(sum(await c.collect()), 30);
    assert.equal(calls, 2);
    assert.deepEqual((await c.collect()).events, (await collectUsage(home)).events);
    await appendFile(p, token(40));
    mode = "fail";
    calls = 0;
    const failed = await c.collect();

    assert.equal(calls, 2);
    assert.equal(failed.coverage.readFailures, 1);
    assert.equal(c.diagnostics().cachedFiles, 0);
    mode = "normal";
    assert.equal(sum(await c.collect()), 40);
    assert.deepEqual((await c.collect()).events, (await collectUsage(home)).events);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
