import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,appendFile,rename,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {collectUsage,createIncrementalCollector,queryUsage} from "../src/server/usage-pipeline.mjs";
test("incremental collector matches full scan across append, archive, rewrite and deletion",async()=>{
 const home=await mkdtemp(join(tmpdir(),"usage-inc-"));
 try{
  await mkdir(join(home,"sessions"));await mkdir(join(home,"archived_sessions"));
  const p=join(home,"sessions","rollout-a.jsonl"),q=join(home,"archived_sessions","rollout-a.jsonl");
  const line=x=>JSON.stringify(x)+"\n";
  const meta=line({type:"session_meta",payload:{id:"a",source:"cli"}});
  const token=n=>line({type:"event_msg",timestamp:"2026-12-09T12:00:00Z",payload:{type:"token_count",info:{total_token_usage:{input_tokens:n,cached_input_tokens:0,output_tokens:0,reasoning_output_tokens:0}}}});
  const c=createIncrementalCollector(home);
  const check=async()=>{const args={scope:"Global",period:"All time"};const now=Date.parse("2026-12-10");assert.deepEqual(queryUsage(await c.collect(),args,now),queryUsage(await collectUsage(home),args,now))};
  await writeFile(p,meta+token(10));await check();await check();assert.equal(c.metrics.hits,1);
  await appendFile(p,token(20));await check();assert.equal(c.metrics.appendReads,1);
  await rename(p,q);await check();await writeFile(q,meta+token(5));await check();await rm(q);await check();
 }finally{await rm(home,{recursive:true,force:true})}
});
