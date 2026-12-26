import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, symlink, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discoverSessions } from "../src/collector/session-discovery.mjs";
import { readSession } from "../src/collector/session-reader.mjs";
import { createIncrementalCollector } from "../src/collector/incremental-collector.mjs";
import { createTokenParser } from "../dist/src/core/token-parser.js";
import { readCatalog } from "../src/server/model-awareness.mjs";
import { readStateMetadata } from "../src/collector/state-metadata.mjs";

test("collector rejects outside paths and symlinked roots; raw messages never enter snapshots", async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), "usage-security-")));

  try {
    const dir = join(home, "sessions");

    await mkdir(dir);
    const outside = join(home, "rollout-secret.jsonl");
    const secret = "PRIVATE_CONVERSATION_SENTINEL";

    await writeFile(outside, secret);
    await symlink(outside, join(dir, "rollout-link.jsonl"));
    await writeFile(
      join(dir, "rollout-a.jsonl"),
      [
        { type: "session_meta", payload: { id: "a", secret } },
        { type: "response_item", payload: { type: "message", content: secret } }
      ]
        .map(JSON.stringify)
        .join("\n") + "\n"
    );

    await assert.rejects(
      readSession({ root: dir, path: outside }, createTokenParser, () => {}),
      /Unsafe/
    );
    await assert.rejects(
      readSession({ root: dir, path: join(dir, "rollout-link.jsonl") }, createTokenParser, () => {}),
      /Unsafe/
    );
    const collector = createIncrementalCollector(home);
    const snapshot = await collector.collect();

    assert.equal(snapshot.sessions.length, 1);
    assert.ok(!JSON.stringify(snapshot).includes(secret));
    assert.ok(!JSON.stringify(collector.diagnostics()).includes(secret));

    await rm(dir, { recursive: true });
    await symlink(home, dir);
    await assert.rejects(async () => {
      for await (const file of discoverSessions(home)) {
        void file;
      }
    }, /Unsafe/);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("oversized or malformed catalog and symlinked database are rejected", async () => {
  const home = await mkdtemp(join(tmpdir(), "usage-security-"));

  try {
    const catalog = join(home, "models_cache.json");

    await writeFile(catalog, "{bad json");
    assert.equal(await readCatalog(home), null);
    await writeFile(catalog, " ".repeat(2100000));
    assert.equal(await readCatalog(home), null);
    await symlink(catalog, join(home, "state_5.sqlite"));
    assert.equal((await readStateMetadata(home)).available, false);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
