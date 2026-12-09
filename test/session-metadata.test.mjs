import test from "node:test";
import assert from "node:assert/strict";
import { extractSessionMetadata,reconcileSessions } from "../src/server/session-metadata.mjs";
const event=(timestamp,total=10)=>({sessionId:"a",timestamp,tokens:{input:total,cached:0,output:0,reasoning:0,total}});
const stream=(events,metadata={id:"a",cwd:"/p"},gaps=0)=>({metadata,events,gaps});
test("extracts only candidate spawn metadata",()=>{
 assert.deepEqual(extractSessionMetadata({id:"b",cwd:"/p",source:{subagent:{thread_spawn:{parent_thread_id:"a",agent_role:"worker",secret:"discard"}}}}),{id:"b",cwd:"/p",parentId:"a",role:"worker"});
 assert.equal(extractSessionMetadata({}),null);
});
test("identical and prefix copies are counted once",()=>{
 const a=event(1),b=event(2);
 const r=reconcileSessions([stream([a]),stream([a,b]),stream([a,b])]);
 assert.equal(r.events.length,2);assert.equal(r.sessions.length,1);assert.equal(r.coverage.conflicts,0);
});
test("divergent copies are excluded",()=>{
 const r=reconcileSessions([stream([event(1)]),stream([event(1,20)])]);
 assert.equal(r.events.length,0);assert.equal(r.coverage.conflicts,1);
});
test("child inherits project through edge, not its worktree cwd",()=>{
 const r=reconcileSessions([stream([]),stream([],{id:"b",cwd:"/worktree",parentId:"a",role:"worker"})]);
 assert.deepEqual(r.edges,[{parentId:"a",childId:"b"}]);
 assert.deepEqual(r.sessions.find(s=>s.id==="b"),{id:"b",role:"worker"});
});
test("conflicting metadata is excluded even when longest copy lacks it",()=>{
 const r=reconcileSessions([stream([event(1),event(2)],{id:"a"}),stream([],{id:"a",cwd:"/p"}),stream([],{id:"a",cwd:"/q"})]);
 assert.equal(r.coverage.conflicts,1);
});
