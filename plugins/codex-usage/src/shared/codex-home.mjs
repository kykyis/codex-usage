import { homedir } from "node:os";
import { join } from "node:path";

export function getCodexHome() {
  return process.env.CODEX_HOME || join(homedir(), ".codex");
}
