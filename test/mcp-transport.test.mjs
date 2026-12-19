import test from "node:test";
import assert from "node:assert/strict";
import { Readable, Writable } from "node:stream";
import { serve, ProtocolError } from "../src/server/mcp-transport.mjs";
import { createDispatcher } from "../src/server/mcp-dispatcher.mjs";

test("transport handles framing and sanitizes unexpected errors", async () => {
  const lines = [
    "{",
    "{}",
    JSON.stringify({ jsonrpc: "2.0", method: "notify" }),
    ...["safe", "unsafe", "ok"].map((method, id) => JSON.stringify({ jsonrpc: "2.0", method, id }))
  ];
  let output = "";

  await serve(
    async (method) => {
      if (method === "safe") {
        throw new ProtocolError(-32602, "Invalid arguments");
      }

      if (method === "unsafe") {
        throw Object.assign(new Error("/private/path"), { code: "ENOENT" });
      }

      return {};
    },
    {
      input: Readable.from([lines.join("\n") + "\n"]),
      output: new Writable({
        write(chunk, encoding, done) {
          output += chunk;
          done();
        }
      })
    }
  );
  const replies = output.trim().split("\n").map(JSON.parse);

  assert.deepEqual(
    replies.map((r) => r.error?.code ?? 0),
    [-32700, -32600, -32602, -32603, 0]
  );
  assert.equal(replies[3].error.message, "Internal error");
  assert.doesNotMatch(output, /private|ENOENT/);
});

test("dispatcher validates arguments and resource before calling application", async () => {
  const calls = [];
  const dispatch = createDispatcher({
    version: "1.0.1",
    usage: {
      read: async (...args) => {
        calls.push(args);

        return { available: true };
      }
    },
    ui: { list: () => ({}), read: () => ({}) }
  });
  const invoke = (args, meta) => dispatch("tools/call", { name: "usage_stats", arguments: args, _meta: meta });

  for (const args of [
    null,
    [],
    {},
    { scope: "Global", period: "All time", path: "/tmp" },
    { scope: "Global", period: "All time", debug: 1 }
  ]) {
    await assert.rejects(invoke(args), { code: -32602 });
  }

  await assert.rejects(dispatch("resources/read", { uri: "file:///etc/passwd" }), { code: -32602 });
  assert.equal((await invoke({ scope: "Session", period: "1 hour" })).structuredContent.available, false);
  assert.equal(calls.length, 0);
  await invoke({ scope: "Session", period: "1 hour" }, { thread_id: "abc" });
  assert.equal(calls[0][1], "abc");
  const tools = (await dispatch("tools/list")).tools;

  assert.ok(tools.every((tool) => tool._meta.ui.visibility.includes("app")));
});
