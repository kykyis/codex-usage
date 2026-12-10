import { createHash } from "node:crypto";
import { lstat, realpath, open } from "node:fs/promises";
import { constants } from "node:fs";
import { readStateMetadata } from "./state-metadata.mjs";
import { discoverSessions, readSession } from "./session-reader.mjs";
import { reconcileSessions } from "./session-metadata.mjs";
import { createTokenParser, parseResponseUsage } from "../../dist/src/core/token-parser.js";
import { createSessionIndex } from "../../dist/src/core/session-index.js";
import { aggregateUsage } from "../../dist/src/core/aggregate.js";

// Internal API only. No user-supplied filesystem paths.
export async function collectUsage(home, readCached) {
  const streams = [];
  let readFailures = 0, discoveryFailed = false;
  try {
    for await (const file of discoverSessions(home)) {
      const events = [];
      try {
        const result = readCached ? await readCached(file) : {...await readSession(file, createTokenParser, event => events.push(event), parseResponseUsage),events};
        streams.push({...result,metadata:result.metadata ? {...result.metadata}:null});
      } catch {
        // Never expose filesystem paths or raw error messages.
        readFailures++;
      }
    }
  } catch { discoveryFailed = true; }
  const state = await readStateMetadata(home);
  for (const stream of streams) {
    const meta = stream.metadata;
    if (!meta) continue;
    const row = state.threads.get(meta.id);
    const parent = state.parents.get(meta.id);
    if (parent && !meta.parentId) meta.parentId = parent;
    if (row?.agent_role && (!meta.role || meta.role === "Main agent")) meta.role = row.agent_role;
    else if (meta.parentId && meta.role === "Main agent") delete meta.role;
    if (!meta.cwd && row?.cwd) meta.cwd = row.cwd;
  }
  const snapshot = reconcileSessions(streams);
  const knownParents=new Map(snapshot.edges.map(e=>[e.childId,e.parentId]));
  let edgeConflicts=0;
  for (const [childId,parentId] of state.parents) {
    if (knownParents.has(childId)) {
      if (knownParents.get(childId)!==parentId) edgeConflicts++;
      continue;
    }
    // Reject cycles rather than attaching unrelated trees.
    const seen=new Set([childId]);
    let cursor=parentId;
    while (cursor && !seen.has(cursor)) { seen.add(cursor); cursor=knownParents.get(cursor); }
    if (cursor) { edgeConflicts++; continue; }
    knownParents.set(childId,parentId);
    snapshot.edges.push({childId,parentId});
  }
  applyAgentFallback(snapshot, knownParents);
  return {...snapshot, coverage:{...snapshot.coverage,readFailures,discoveryFailed,edgeConflicts,stateAvailable:state.available}};
}

// Classify only after merging real role evidence and accepted parent edges.
export function applyAgentFallback(snapshot, knownParents) {
  const roles = new Map();
  for (const session of snapshot.sessions) {
    if ((session.isSubagent || knownParents.has(session.id)) &&
        (!session.role || session.role === "Main agent")) {
      session.role = "Subagent (unspecified)";
    }
    if (session.role) roles.set(session.id, session.role);
  }
  for (const event of snapshot.events) {
    const role = roles.get(event.sessionId);
    if (role) event.role = role;
  }
}

// Cache is process-local, scoped to one home, and replaced on every discovery.
export function createIncrementalCollector(home, {read = readSession} = {}) {
  let cache = new Map(), pending;
  const metrics = {hits:0,fullReads:0,appendReads:0,bytesRead:0,scans:0};
  let lastScan=null;
  const diagnostics=()=>({totals:{...metrics},lastScan: lastScan&&{...lastScan},cachedFiles:cache.size,cachedEvents:[...cache.values()].reduce((n,e)=>n+e.result.events.length,0),heapUsedBytes:process.memoryUsage().heapUsed});
  const identity = s => [s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs].join(":");
  async function signature(file, offset) {
    if (await realpath(file.path) !== file.path) throw new Error("Unsafe session file");
    const h = await open(file.path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try {
      const st=await h.stat();
      if (!st.isFile() || st.size<offset) throw new Error("Changed session file");
      const size=Math.min(4096,offset), first=Buffer.alloc(size), last=Buffer.alloc(size);
      const a=await h.read(first,0,size,0), b=await h.read(last,0,size,offset-size);
      metrics.bytesRead+=a.bytesRead+b.bytesRead;
      if (a.bytesRead!==size || b.bytesRead!==size) throw new Error("Changed session file");
      // Hash only boundary samples, never retain conversation bytes.
      return createHash("sha256").update(first).update(last).digest("hex");
    } finally {await h.close()}
  }
  async function scan() {
    const started=performance.now(), before={...metrics};
    const next=new Map();
    const snapshot=await collectUsage(home,async file=>{
      const old=cache.get(file.path);
      for(let attempt=0;attempt<2;attempt++){
        const st=await lstat(file.path);
        if (!st.isFile() || await realpath(file.path)!==file.path) throw new Error("Unsafe session file");
        const key=identity(st);
        if(attempt===0 && old?.key===key){metrics.hits++;next.set(file.path,old);return old.result}
        const plain=!file.path.endsWith(".zst");
        let checkpoint=plain?{}:undefined;
        try {
          if(attempt===0 && plain && old?.checkpoint && st.dev===old.dev && st.ino===old.ino && st.size>old.size &&
              await signature(file,old.checkpoint.offset)===old.signature){
            checkpoint=old.checkpoint;metrics.appendReads++;
          }else metrics.fullReads++;
          const events=[];
          const result={...await read(file,createTokenParser,e=>events.push(e),parseResponseUsage,checkpoint,n=>{metrics.bytesRead+=n}),events};
          const sig=checkpoint?await signature(file,checkpoint.offset):undefined;
          const after=await lstat(file.path);
          if(identity(after)!==key) throw new Error("Session changed during scan");
          next.set(file.path,{key,dev:st.dev,ino:st.ino,size:st.size,checkpoint,signature:sig,result});
          return result;
        }catch(error){
          if(attempt===1)throw error;
        }
      }
      throw new Error("Unstable session file");
    });
    cache=next;
    metrics.scans++;
    lastScan={durationMs:Math.round((performance.now()-started)*100)/100,...Object.fromEntries(Object.keys(metrics).map(k=>[k,metrics[k]-before[k]]))};
    return snapshot;
  }
  return {metrics,diagnostics,async fullReload(){if(pending)await pending;cache.clear();return this.collect()},collect(){if(!pending)pending=scan().finally(()=>{pending=undefined});return pending}};
}

const periods = new Map([
  ["1 hour",3600000],["3 hours",10800000],["12 hours",43200000],
  ["24 hours",86400000],["7 days",604800000],["30 days",2592000000],
  ["1 year",31536000000],["All time",null],
]);

export function queryUsage(snapshot, {scope,period,activeId}, now = Date.now()) {
  if (!["Session","Project","Global"].includes(scope) || !periods.has(period) ||
      !Number.isSafeInteger(now) || now < 1 || (scope !== "Global" && (typeof activeId !== "string" || !activeId))) {
    throw new RangeError("Invalid usage query");
  }
  const index = createSessionIndex(snapshot.sessions,snapshot.edges);
  const selection = index.select(scope,activeId);
  const coverage = snapshot.coverage;
  if (!selection.available || coverage.discoveryFailed && snapshot.sessions.length === 0) {
    return {available:false,coverage};
  }
  const duration = periods.get(period);
  let start = duration === null ? now-1 : now-duration;
  if (duration === null) {
    for (const event of snapshot.events) {
      if (selection.ids.has(event.sessionId) && event.timestamp < start) start=event.timestamp;
    }
  }
  const bucketCount = period === "1 hour" || period === "3 hours" ? 12 : period === "12 hours" ? 18 : 24;
  const stats = aggregateUsage(snapshot.events,selection.ids,start,now,bucketCount);
  return {available:true,coverage,...stats,context:scope==="Session"?snapshot.contexts?.get(activeId)??null:null,updatedAt:now};
}
