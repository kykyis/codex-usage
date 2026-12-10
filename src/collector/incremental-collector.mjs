import { createHash } from "node:crypto";
import { lstat, realpath, open } from "node:fs/promises";
import { constants } from "node:fs";
import { readSession } from "./session-reader.mjs";
import { collectUsage } from "./usage-pipeline.mjs";
import { createTokenParser, parseResponseUsage } from "../../dist/src/core/token-parser.js";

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
  async function readStableSession(file, next) {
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
  }

  async function scan() {
    const started=performance.now(), before={...metrics};
    const next=new Map();
    const snapshot=await collectUsage(home,async file=>{
      return readStableSession(file, next);
    });
    cache=next;
    metrics.scans++;
    lastScan={durationMs:Math.round((performance.now()-started)*100)/100,...Object.fromEntries(Object.keys(metrics).map(k=>[k,metrics[k]-before[k]]))};
    return snapshot;
  }
  return {metrics,diagnostics,async fullReload(){if(pending)await pending;cache.clear();return this.collect()},collect(){if(!pending)pending=scan().finally(()=>{pending=undefined});return pending}};
}


