import test from "node:test";
import assert from "node:assert/strict";
import { createTokenParser } from "../dist/src/core/token-parser.js";
const event=(input,cached,output,reasoning,time="2026-12-09T12:00:00Z")=>JSON.stringify({timestamp:time,type:"event_msg",payload:{type:"token_count",info:{total_token_usage:{input_tokens:input,cached_input_tokens:cached,output_tokens:output,reasoning_output_tokens:reasoning,total_tokens:input+output},last_token_usage:{input_tokens:999}}}});
test("cumulative deltas are disjoint and duplicate snapshots ignored",()=>{
 const p=createTokenParser();
 assert.deepEqual(p(event(100,80,20,10)).tokens,{input:20,cached:80,output:10,reasoning:10,total:120});
 assert.equal(p(event(100,80,20,10)).kind,"duplicate");
 assert.deepEqual(p(event(150,100,30,15)).tokens,{input:30,cached:20,output:5,reasoning:5,total:60});
});
test("ignores alternate records and conversation bodies",()=>{
 const p=createTokenParser();
 assert.equal(p(JSON.stringify({type:"token_usage_record",payload:{input_tokens:100}})).kind,"ignored");
 assert.equal(p(JSON.stringify({type:"response_item",payload:{text:"private"}})).kind,"ignored");
 assert.equal(p(event(10,0,1,0)).tokens.total,11);
});
test("reset is not counted; subsequent delta is counted",()=>{
 const p=createTokenParser();p(event(100,80,20,10));
 assert.equal(p(event(10,0,1,0)).kind,"discontinuity");
 assert.equal(p(event(20,0,2,0)).tokens.total,11);
});
test("invalid counters do not fabricate usage",()=>{
 const p=createTokenParser();p(event(100,80,20,10));
 assert.equal(p(event(110,120,21,10)).kind,"invalid");
 assert.equal(p(event(130,90,25,11)).kind,"discontinuity");
 assert.equal(p(event(140,90,26,11)).tokens.total,11);
 assert.equal(p("{").kind,"invalid");
});
test("missing counters are unavailable, not zero",()=>{
 const p=createTokenParser();
 assert.equal(p(JSON.stringify({timestamp:"2026-12-09T12:00:00Z",type:"event_msg",payload:{type:"token_count",info:{total_token_usage:{input_tokens:10}}}})).kind,"invalid");
});
