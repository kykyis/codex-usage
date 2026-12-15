import test from "node:test";
import assert from "node:assert/strict";
import {staticProcessIds,processReferences} from "../src/collector/execution-process-references.mjs";
test("literal process references are conservative and deduplicated",()=>{
 assert.deepEqual(staticProcessIds('await tools.write_stdin({session_id:123,chars:""});await tools.write_stdin({chars:"",session_id:123})'),["123"]);
 for(const script of ['// write_stdin({session_id:123})','"write_stdin({session_id:123})"','tools.write_stdin({session_id:123+1})','tools.write_stdin({session_id:x})','tools.write_stdin({session_id:123,session_id:456})','tools.write_stdin({session_id:123,...x})'])assert.deepEqual(staticProcessIds(script),[],script);
});
test("references require unique process identity in the same thread",()=>{
 const call={id:"1",threadId:"a",kind:"call",toolName:"exec",arguments:"await tools.write_stdin({session_id:123})"};
 const shell={id:"2",threadId:"a",kind:"shell",processId:"123"};
 assert.deepEqual(processReferences([call,shell]).get("1"),[{processId:"123",eventId:"2",provenance:"static_literal"}]);
 assert.equal(processReferences([call,shell,{...shell,id:"3"}]).size,0);
 assert.equal(processReferences([call,{...shell,threadId:"b"}]).size,0);
});

test("unsafe numeric literals and unrelated methods are ignored",()=>{
 assert.deepEqual(staticProcessIds("tools.write_stdin({session_id:9007199254740993})"),[]);
 assert.deepEqual(staticProcessIds('tools.write_stdin({session_id:"9007199254740993"})'),["9007199254740993"]);
 assert.deepEqual(staticProcessIds("other.write_stdin({session_id:123})"),[]);
});
