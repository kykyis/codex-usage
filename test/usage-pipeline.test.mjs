import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp,mkdir,writeFile,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collectUsage,queryUsage } from "../src/server/usage-pipeline.mjs";
const now=Date.parse("2026-12-09T12:00:00Z");
function log(id,cwd,input,source="cli"){
 return [{type:"session_meta",payload:{id,cwd,source}},
 {type:"turn_context",payload:{model:"m"}},
 {type:"event_msg",timestamp:new Date(now-1000).toISOString(),payload:{type:"token_count",info:{total_token_usage:{input_tokens:input,cached_input_tokens:0,output_tokens:0,reasoning_output_tokens:0}}}}].map(JSON.stringify).join("\n")+"\n";
}
test("full pipeline reconciles archive and includes child in session and project",async()=>{
 const home=await mkdtemp(join(tmpdir(),"usage-pipeline-"));
 try{
  for(const d of ["sessions","archived_sessions"])await mkdir(join(home,d));
  const root=log("a","/p",100);
  await writeFile(join(home,"sessions","rollout-a.jsonl"),root);
  await writeFile(join(home,"archived_sessions","rollout-a.jsonl"),root);
  await writeFile(join(home,"sessions","rollout-b.jsonl"),log("b","/worktree",20,{subagent:{thread_spawn:{parent_thread_id:"a",agent_role:"worker"}}}));
  await writeFile(join(home,"sessions","rollout-c.jsonl"),log("c","/p",30));
  await writeFile(join(home,"sessions","rollout-d.jsonl"),log("d","/q",40));
  const s=await collectUsage(home);
  for(const [scope,total] of [["Session",120],["Project",150],["Global",190]]){
   const r=queryUsage(s,{scope,period:"All time",activeId:"a"},now);
   assert.equal(r.available,true);assert.equal(r.total.total,total);
   assert.equal(r.buckets.reduce((n,b)=>n+b.tokens.total,0),total);
   assert.equal(r.models[0].tokens.total,total);
   assert.equal(r.coverage.complete,false);
  }
  assert.equal(queryUsage(s,{scope:"Session",period:"1 hour",activeId:"missing"},now).available,false);
  assert.throws(()=>queryUsage(s,{scope:"Global",period:"invalid"},now));
 }finally{await rm(home,{recursive:true,force:true})}
});
test("missing home is unavailable, not a successful zero",async()=>{
 const home=await mkdtemp(join(tmpdir(),"usage-missing-"));
 await rm(home,{recursive:true,force:true});
 const s=await collectUsage(home);
 assert.equal(s.coverage.discoveryFailed,true);
 assert.equal(queryUsage(s,{scope:"Global",period:"1 hour"},now).available,false);
});
