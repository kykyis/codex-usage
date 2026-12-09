import { extractSessionMetadata } from "./session-metadata.mjs";
import { readdir, realpath, open, lstat } from "node:fs/promises";
import { constants } from "node:fs";
import { homedir } from "node:os";
import { join, resolve, relative, isAbsolute, sep } from "node:path";
import { createInterface } from "node:readline";

const inside = (root, path) => {
  const rel = relative(root, path);
  return rel !== "" && rel !== ".." && !rel.startsWith(".."+sep) && !isAbsolute(rel);
};

// Internal configuration only; never expose a path argument through MCP.
export async function* discoverSessions(home = process.env.CODEX_HOME || join(homedir(), ".codex")) {
  const root = await realpath(resolve(home));
  for (const name of ["sessions", "archived_sessions"]) {
    const dir = join(root,name);
    let stat;
    try { stat = await lstat(dir); } catch (e) { if(e.code==="ENOENT") continue; throw e; }
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Unsafe session directory");
    const pending = [dir];
    while (pending.length) {
      const current = pending.pop();
      if (await realpath(current) !== current) throw new Error("Unsafe session directory");
      for (const entry of await readdir(current,{withFileTypes:true})) {
        const path = join(current,entry.name);
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) pending.push(path);
        else if (entry.isFile() && /^rollout-.*\.jsonl$/.test(entry.name)) yield {root:dir,path};
      }
    }
  }
}

export async function readSession(file, createParser, onUsage, parseResponseUsage) {
  const {root,path} = file;
  if (!inside(root,path) || await realpath(path) !== path) throw new Error("Unsafe session file");
  const handle = await open(path,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let stream;
  let reader;
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error("Not a regular session file");
    const parse = createParser();
    let metadata = null, model, gaps = 0;
    const legacy = [], responses = [], seen = new Map(), turnModels = new Map();
    let responseInvalid = false;
    stream = handle.createReadStream({autoClose:false,encoding:"utf8"});
    reader = createInterface({input:stream,crlfDelay:Infinity});
    for await (const line of reader) {
      let record;
      try { record = JSON.parse(line); } catch { gaps++; continue; }
      const payload = record?.payload;
      if (record?.type === "session_meta" && typeof payload?.id === "string" && metadata === null) {
        metadata = extractSessionMetadata(payload);
      }
      if(record?.type === "turn_context") {
        model = typeof payload?.model === "string" ? payload.model : undefined;
        if (model && typeof payload.turn_id === "string") turnModels.set(payload.turn_id,model);
      }
      if (parseResponseUsage && record?.type === "token_usage_record") {
        const response = parseResponseUsage(record);
        if (response.kind !== "usage" || !metadata || payload.thread_id !== metadata.id ||
            typeof payload.response_id !== "string" || !payload.response_id) {
          responseInvalid = true;
        } else {
          const explicit = typeof payload.model === "string" && payload.model ? payload.model : turnModels.get(payload.turn_id);
          const event = {sessionId:metadata.id,timestamp:response.timestamp,tokens:response.tokens,...(explicit?{model:explicit}:{})};
          const previous = seen.get(payload.response_id);
          if (!previous) { seen.set(payload.response_id,event); responses.push(event); }
          else if (JSON.stringify(previous) !== JSON.stringify(event)) responseInvalid = true;
        }
      }
      const result = parse(line);
      if(result.kind === "invalid" || result.kind === "discontinuity") gaps++;
      if(result.kind === "usage") {
        if(!metadata) { gaps++; continue; }
        legacy.push({sessionId:metadata.id,timestamp:result.timestamp,tokens:result.tokens,...(model?{model}:{})});
      }
    }
    // Match individual deltas in stream order. Keep unmatched legacy usage.
    // Never add unmatched response records to an existing cumulative stream.
    const keys = ["input","cached","output","reasoning"];
    let cursor = 0;
    const selected = legacy.length ? legacy.map(event => {
      if (responseInvalid) return event;
      while (cursor < responses.length && responses[cursor].timestamp < event.timestamp-5000) { cursor++; gaps++; }
      const candidate = responses[cursor];
      if (!candidate || candidate.timestamp > event.timestamp ||
          event.timestamp-candidate.timestamp > 5000 ||
          !keys.every(k=>candidate.tokens[k]===event.tokens[k])) return event;
      cursor++;
      return candidate;
    }) : responseInvalid ? [] : responses;
    if (responseInvalid || legacy.length && cursor !== responses.length) gaps++;
    for (const event of selected) await onUsage(event);
    return {metadata,gaps,events:selected.length};
  } finally { reader?.close(); stream?.destroy(); await handle.close(); }
}
