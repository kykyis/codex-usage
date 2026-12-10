import { extractSessionMetadata } from "./session-metadata.mjs";
import { readdir, realpath, open, lstat } from "node:fs/promises";
import { constants } from "node:fs";
import { homedir } from "node:os";
import { join, resolve, relative, isAbsolute, sep } from "node:path";
import { createInterface } from "node:readline";
import * as zlib from "node:zlib";
import { pipeline } from "node:stream/promises";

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
        else if (entry.isFile() && /^rollout-.*\.jsonl(?:\.zst)?$/.test(entry.name)) yield {root:dir,path};
      }
    }
  }
}

export async function readSession(file, createParser, onUsage, parseResponseUsage, checkpoint, onBytes = ()=>{}) {
  const {root,path} = file;
  if (!inside(root,path) || await realpath(path) !== path) throw new Error("Unsafe session file");
  const handle = await open(path,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let stream;
  let reader;
  let decoded;
  let completion;
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error("Not a regular session file");
    const parse = checkpoint?.parse ?? createParser();
    let {metadata = null, model, gaps = 0, boundary, context = null, hasLegacy = false} = checkpoint ?? {};
    const {legacy = [], responses = [], seen = new Map(), turnModels = new Map(), conflicts = new Set()} = checkpoint ?? {};
    const incremental = checkpoint !== undefined;
    const start = checkpoint?.offset ?? 0;
    let end = stat.size;
    if (incremental && (path.endsWith(".zst") || start > end)) throw new Error("Invalid checkpoint");
    if (!path.endsWith(".zst")) {
      // Only commit complete newline-terminated records; never retain raw tails.
      const buf = Buffer.alloc(65536);
      let found = false;
      while (end > start && !found) {
        const pos = Math.max(start,end-buf.length);
        const {bytesRead} = await handle.read(buf,0,end-pos,pos);
        onBytes(bytesRead);
        if (bytesRead !== end-pos) throw new Error("File changed during scan");
        const i = buf.subarray(0,bytesRead).lastIndexOf(10);
        if (i >= 0) { end = pos+i+1; found=true; } else end=pos;
      }
    }
    stream = end > start ? handle.createReadStream({autoClose:false,start,end:end-1}) : null;
    if (stream) stream.on("data",chunk=>onBytes(chunk.length));
    if (path.endsWith(".zst")) {
      if (typeof zlib.createZstdDecompress !== "function") throw new Error("Zstandard unavailable");
      decoded = zlib.createZstdDecompress();
      // Attach rejection handler immediately; await before emitting any usage.
      completion = pipeline(stream,decoded).then(()=>null,error=>error);
    }
    if (stream) reader = createInterface({input:decoded ?? stream,crlfDelay:Infinity});
    for await (const line of reader ?? []) {
      let record;
      try { record = JSON.parse(line); } catch { gaps++; continue; }
      if (!record || typeof record !== "object") { gaps++; continue; }
      const payload = record?.payload;
      if (record?.type === "session_meta" && typeof payload?.id === "string" && metadata === null) {
        metadata = extractSessionMetadata(payload);
        if (Number.isSafeInteger(payload.subagent_history_start_ordinal) && payload.subagent_history_start_ordinal >= 0) boundary = payload.subagent_history_start_ordinal;
      }
      // Inherited records are not requests made by this thread.
      if (boundary !== undefined && record.type !== "session_meta") {
        if (!Number.isSafeInteger(record.ordinal)) { gaps++; continue; }
        if (record.ordinal < boundary) continue;
      }
      if (record.type === "compacted" || (record.type === "event_msg" && payload?.type === "context_compacted")) context = null;
      if (record.type === "event_msg" && payload?.type === "token_count" && payload.info != null) {
        const used=payload.info.last_token_usage?.total_tokens, capacity=payload.info.model_context_window;
        const timestamp=Date.parse(record.timestamp);
        context=Number.isSafeInteger(used)&&used>=0&&Number.isSafeInteger(capacity)&&capacity>0&&Number.isFinite(timestamp)
          ? {used,capacity,timestamp,percent:capacity<=12000?100:100-Math.round(100*Math.max(0,capacity-Math.max(12000,used))/(capacity-12000))} : null;
      }
      if(record?.type === "turn_context") {
        model = typeof payload?.model === "string" ? payload.model : undefined;
        if (model && typeof payload.turn_id === "string") turnModels.set(payload.turn_id,model);
      }
      if (parseResponseUsage && record?.type === "token_usage_record") {
        const response = parseResponseUsage(record);
        if (response.kind !== "usage" || !metadata || payload.thread_id !== metadata.id ||
            typeof payload.response_id !== "string" || !payload.response_id) {
          gaps++;
        } else {
          const explicit = typeof payload.model === "string" && payload.model ? payload.model : turnModels.get(payload.turn_id);
          const event = {sessionId:metadata.id,timestamp:response.timestamp,tokens:response.tokens,...(explicit?{model:explicit}:{})};
          const previous = seen.get(payload.response_id);
          if (!previous) { seen.set(payload.response_id,event); responses.push({id:payload.response_id,event}); }
          else if (JSON.stringify(previous) !== JSON.stringify(event)) { conflicts.add(payload.response_id); gaps++; }
        }
      }
      if (record?.type === "event_msg" && payload?.type === "token_count" && payload.info != null) hasLegacy = true;
      const result = parse(line);
      if(result.kind === "invalid" || result.kind === "discontinuity") gaps++;
      if(result.kind === "usage") {
        if(!metadata) { gaps++; continue; }
        legacy.push({sessionId:metadata.id,timestamp:result.timestamp,tokens:result.tokens,...(model?{model}:{})});
      }
    }
    if (completion) {
      const error = await completion;
      if (error) throw error;
    }
    if (incremental) Object.assign(checkpoint,{parse,metadata,model,gaps,boundary,context,hasLegacy,legacy,responses,seen,turnModels,conflicts,offset:end});
    const valid = responses.filter(r=>!conflicts.has(r.id)).map(r=>r.event);
    // A match must be unique in both directions. Preserve legacy timestamps and totals.
    const keys = ["input","cached","output","reasoning"];
    const candidates = legacy.map(()=>[]);
    const counts = new Map();
    const ordered = [...valid].sort((a,b)=>a.timestamp-b.timestamp);
    let first = 0;
    for (let i=0;i<legacy.length;i++) {
      const event = legacy[i];
      while (first<ordered.length && ordered[first].timestamp<event.timestamp-5000) first++;
      for (let j=first;j<ordered.length && ordered[j].timestamp<=event.timestamp;j++) {
        const candidate=ordered[j];
        if (!keys.every(k=>candidate.tokens[k]===event.tokens[k])) continue;
        candidates[i].push(candidate);
        counts.set(candidate,(counts.get(candidate)??0)+1);
      }
    }
    const matched = new Set();
    const selected = hasLegacy ? legacy.map((event,i)=>{
      const matches=candidates[i];
      if (matches.length===1 && counts.get(matches[0])===1) {
        const candidate=matches[0];
        matched.add(candidate);
        return {...event,model:candidate.model};
      }
      if (matches.length) { gaps++; return {...event,model:undefined}; }
      return event;
    }) : valid;
    if (hasLegacy) gaps += valid.length-matched.size;
    for (const event of selected) await onUsage(event);
    return {metadata,gaps,events:selected.length,context};
  } finally { reader?.close(); decoded?.destroy(); stream?.destroy(); if (completion) await completion; await handle.close(); }
}
