import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readExecutionSession } from "../src/collector/execution-reader.mjs";

test("reads complete records from selected session and rejects wrong identity", async () => {
  const root = await mkdtemp(join(tmpdir(),"execution-"));
  const path = join(root,"rollout-test.jsonl");
  try {
    const records = [
      {type:"session_meta",payload:{id:"root"}},
      {type:"response_item",timestamp:"2026-12-15T00:00:02Z",payload:{type:"custom_tool_call_output",call_id:"c",output:"ok"}},
      {type:"response_item",timestamp:"2026-12-15T00:00:01Z",payload:{type:"custom_tool_call",name:"exec",call_id:"c",input:"text('ok')"}}
    ];
    await writeFile(path,records.map(x=>JSON.stringify(x)).join("\n")+"\ninvalid\n{");
    const result = await readExecutionSession({root,path},"root");
    assert.equal(result.gaps,1);
    assert.deepEqual(result.events.map(x=>x.title),["Grouped tool call","Group output"]);
    assert.equal(result.events[1].relatedEventId,"3");
    await assert.rejects(readExecutionSession({root,path},"other"),/identity/);
  } finally { await rm(root,{recursive:true,force:true}); }
});
