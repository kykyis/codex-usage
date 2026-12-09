import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp,mkdir,writeFile,symlink,rm,realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discoverSessions,readSession } from "../src/server/session-reader.mjs";
import { createTokenParser } from "../dist/src/core/token-parser.js";
test("discovers only rollout files and extracts allowed fields",async()=>{
 const home=await realpath(await mkdtemp(join(tmpdir(),"usage-test-")));
 try {
  const dir=join(home,"sessions");await mkdir(dir);
  const path=join(dir,"rollout-test.jsonl");
  await writeFile(join(home,"auth.json"),"secret");
  await symlink(join(home,"auth.json"),join(dir,"rollout-link.jsonl"));
  await writeFile(path,[{type:"session_meta",payload:{id:"a",cwd:"/project",secret:"discard"}},{type:"turn_context",payload:{model:"m"}},{type:"event_msg",timestamp:"2026-12-09T12:00:00Z",payload:{type:"token_count",info:{total_token_usage:{input_tokens:10,cached_input_tokens:5,output_tokens:2,reasoning_output_tokens:1}}}}].map(JSON.stringify).join("\n")+"\n");
  const files=[];for await(const f of discoverSessions(home))files.push(f);
  assert.equal(files.length,1);
  const events=[];const result=await readSession(files[0],createTokenParser,e=>events.push(e));
  assert.deepEqual(result.metadata,{id:"a",cwd:"/project"});
  assert.equal(events[0].tokens.total,12);assert.equal(events[0].model,"m");
  assert.equal(result.gaps,0);
 }finally{await rm(home,{recursive:true,force:true})}
});
