import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, appendFile, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { createExecutionService } from "../src/server/execution-service.mjs";
const home=await realpath(await mkdtemp(join(tmpdir(),"execution-service-bench-")));
const id="00000000-0000-0000-0000-000000000001";
const count=50000;
const service=createExecutionService({home});
const line=i=>JSON.stringify({type:"response_item",timestamp:new Date(1760000000000+i).toISOString(),payload:{type:"custom_tool_call_output",call_id:String(i),output:"x".repeat(1024)}})+"\n";
try{
  const dir=join(home,"sessions");
  await mkdir(dir);
  const path=join(dir,"rollout-"+id+".jsonl");
  await writeFile(path,JSON.stringify({type:"session_meta",payload:{id}})+"\n"+Array.from({length:count},(_,i)=>line(i)).join(""));
  for(let i=2;i<=100;i++){
    const other="00000000-0000-0000-0000-"+String(i).padStart(12,"0");
    await writeFile(join(dir,"rollout-"+other+".jsonl"),JSON.stringify({type:"session_meta",payload:{id:other}})+"\n");
  }
  async function measure(label,kind,args={}){
    global.gc?.();
    const before=process.memoryUsage();
    const start=performance.now();
    const result=await service.read(kind,args,id);
    const elapsedMs=performance.now()-start;
    assert.equal(result.available,true);
    console.log(JSON.stringify({label,elapsedMs,heapDelta:process.memoryUsage().heapUsed-before.heapUsed,total:result.total,responseBytes:Buffer.byteLength(JSON.stringify(result))}));
    return result;
  }
  await measure("agents","agents");
  const cold=await measure("cold page","events");
  assert.equal(cold.total,count);
  await measure("unchanged page","events");
  await appendFile(path,line(count));
  const updated=await measure("append page","events");
  assert.equal(updated.total,count+1);
  await measure("detail","detail",{eventId:updated.events.at(-1).id,generation:updated.generation});
  await measure("older page","events",{before:updated.nextBefore,generation:updated.generation});
}finally{service.dispose();await rm(home,{recursive:true,force:true});}
