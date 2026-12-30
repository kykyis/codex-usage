import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readStateMetadata } from "../src/collector/state-metadata.mjs";

test("reads custom roles and spawn edges", async (t) => {
  let DatabaseSync;

  try {
    ({ DatabaseSync } = await import("node:sqlite"));
  } catch {
    t.skip("SQLite unavailable in runtime");

    return;
  }

  const home = await mkdtemp(join(tmpdir(), "usage-state-"));

  try {
    const db = new DatabaseSync(join(home, "state_5.sqlite"));

    try {
      db.exec(
        "CREATE TABLE threads(id TEXT PRIMARY KEY, agent_role TEXT, cwd TEXT); CREATE TABLE thread_spawn_edges(parent_thread_id TEXT, child_thread_id TEXT PRIMARY KEY, status TEXT); INSERT INTO threads VALUES ('child','Luna','/project'); INSERT INTO thread_spawn_edges VALUES ('root','child','closed');"
      );
    } finally {
      db.close();
    }

    const state = await readStateMetadata(home);

    assert.equal(state.available, true);
    assert.equal(state.threads.get("child").agent_role, "Luna");
    assert.equal(state.parents.get("child"), "root");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
test("missing database is optional", async () => {
  const home = await mkdtemp(join(tmpdir(), "usage-state-"));

  try {
    const state = await readStateMetadata(home);

    assert.equal(state.available, false);
    assert.equal(state.threads.size, 0);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
