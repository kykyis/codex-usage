import { readdir, realpath, lstat } from "node:fs/promises";
import { getCodexHome } from "../shared/codex-home.mjs";
import { join, resolve } from "node:path";

// Internal configuration only; never expose a path argument through MCP.
export async function* discoverSessions(home = getCodexHome()) {
  const root = await realpath(resolve(home));

  for (const name of ["sessions", "archived_sessions"]) {
    const dir = join(root, name);
    let stat;

    try {
      stat = await lstat(dir);
    } catch (e) {
      if (e.code === "ENOENT") {
        continue;
      }

      throw e;
    }

    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      throw new Error("Unsafe session directory");
    }

    const pending = [dir];

    while (pending.length) {
      const current = pending.pop();

      if ((await realpath(current)) !== current) {
        throw new Error("Unsafe session directory");
      }

      for (const entry of await readdir(current, { withFileTypes: true })) {
        const path = join(current, entry.name);

        if (entry.isSymbolicLink()) {
          continue;
        }

        if (entry.isDirectory()) {
          pending.push(path);
        } else if (entry.isFile() && /^rollout-.*\.jsonl(?:\.zst)?$/.test(entry.name)) {
          yield { root: dir, path };
        }
      }
    }
  }
}
