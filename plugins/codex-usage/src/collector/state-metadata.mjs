import { realpath, lstat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { getCodexHome } from "../shared/codex-home.mjs";

// Fixed local database and explicit column allowlist. No conversation fields.
export async function readStateMetadata(home = getCodexHome()) {
  const threads = new Map(),
    parents = new Map();
  let db;

  try {
    const path = await validatedStatePath(home);
    const { DatabaseSync } = await import("node:sqlite");

    db = new DatabaseSync(path, { readOnly: true });

    for (const row of db.prepare("SELECT id, agent_role, cwd FROM threads").iterate()) {
      if (typeof row.id === "string") {
        threads.set(row.id, row);
      }
    }

    for (const row of db.prepare("SELECT parent_thread_id, child_thread_id FROM thread_spawn_edges").iterate()) {
      if (
        typeof row.parent_thread_id === "string" &&
        typeof row.child_thread_id === "string" &&
        row.parent_thread_id !== row.child_thread_id
      ) {
        parents.set(row.child_thread_id, row.parent_thread_id);
      }
    }

    return { threads, parents, available: true };
  } catch {
    return { threads: new Map(), parents: new Map(), available: false };
  } finally {
    db?.close();
  }
}

async function validatedStatePath(home) {
  const root = await realpath(resolve(home));
  const path = join(root, "state_5.sqlite");
  const stat = await lstat(path);

  if (!stat.isFile() || stat.isSymbolicLink() || (await realpath(path)) !== path) {
    throw new Error("Unsafe state database");
  }

  for (const suffix of ["-wal", "-shm"]) {
    try {
      const side = await lstat(path + suffix);

      if (!side.isFile() || side.isSymbolicLink()) {
        throw new Error("Unsafe sidecar");
      }
    } catch (e) {
      if (e.code !== "ENOENT") {
        throw e;
      }
    }
  }

  return path;
}
