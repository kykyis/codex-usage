import test from "node:test";
import assert from "node:assert/strict";
import {parseTurnBoundary,indexTurns} from "../src/collector/execution-turns.mjs";
const boundary=(type,ordinal,threadId="a",fields={})=>parseTurnBoundary({type:"event_msg",payload:{type,turn_id:"t",...fields}},ordinal,threadId);
const lookup=(items,thread="a")=>indexTurns(items).get(JSON.stringify([thread,"t"]));
test("unique lifecycle, explicit duration and thread isolation",()=>{
  const start=boundary("task_started",1);
  const end=boundary("task_complete",2,"a",{duration_ms:0});
  assert.equal(lookup([start]).status,"running");
  assert.equal(lookup([start,end]).status,"completed");
  assert.equal(lookup([start,end]).durationMs,0);
  assert.equal(lookup([start,end]).durationSource,"explicit");
  assert.equal(lookup([start,end,boundary("turn_aborted",3,"b")],"b").status,"aborted");
});
test("conflicting boundaries never become a valid lifecycle",()=>{
  const start=boundary("task_started",1);
  const end=boundary("task_complete",2);
  for(const items of [[start,start,end],[start,end,end],[boundary("task_started",3),end]]){
    assert.equal(lookup(items).status,"unknown");
    assert.equal(lookup(items).conflict,true);
  }
  assert.equal(lookup([boundary("task_complete",2,"a",{duration_ms:-1})]).durationMs,null);
  assert.equal(indexTurns([boundary("task_started",1,"a",{turn_id:" "})]).size,0);
});
