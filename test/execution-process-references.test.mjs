import test from "node:test";
import assert from "node:assert/strict";
import {
  staticProcessIds,
  processReferences,
  processNavigation
} from "../src/collector/execution-process-references.mjs";
test("literal process references are conservative and deduplicated", () => {
  assert.deepEqual(
    staticProcessIds(
      'await tools.write_stdin({session_id:123,chars:""});await tools.write_stdin({chars:"",session_id:123})'
    ),
    ["123"]
  );

  for (const script of [
    "// write_stdin({session_id:123})",
    '"write_stdin({session_id:123})"',
    "tools.write_stdin({session_id:123+1})",
    "tools.write_stdin({session_id:x})",
    "tools.write_stdin({session_id:123,session_id:456})",
    "tools.write_stdin({session_id:123,...x})"
  ]) {
    assert.deepEqual(staticProcessIds(script), [], script);
  }
});
test("references require unique process identity in the same thread", () => {
  const call = {
    id: "1",
    threadId: "a",
    kind: "call",
    toolName: "exec",
    arguments: "await tools.write_stdin({session_id:123})"
  };
  const shell = { id: "2", threadId: "a", kind: "shell", processId: "123" };

  assert.deepEqual(processReferences([call, shell]).get("1"), [
    { processId: "123", eventId: "2", provenance: "static_literal" }
  ]);
  assert.equal(processReferences([call, shell, { ...shell, id: "3" }]).size, 0);
  assert.equal(processReferences([call, { ...shell, threadId: "b" }]).size, 0);
});

test("unsafe numeric literals and unrelated methods are ignored", () => {
  assert.deepEqual(staticProcessIds("tools.write_stdin({session_id:9007199254740993})"), []);
  assert.deepEqual(staticProcessIds('tools.write_stdin({session_id:"9007199254740993"})'), ["9007199254740993"]);
  assert.deepEqual(staticProcessIds("other.write_stdin({session_id:123})"), []);
});

test("mixed shell scripts preserve literal process references", () => {
  const script =
    'text((await tools.write_stdin({session_id:1518,chars:"",yield_time_ms:1000,max_output_tokens:2000})).output)\n' +
    'text((await tools.exec_command({cmd:"jdk=\\"$HOME/.sdkman/java/bin\\"; git status"})).output)';

  assert.deepEqual(staticProcessIds(script), ["1518"]);
  assert.deepEqual(staticProcessIds("/* tools.write_stdin({session_id:99}) */ tools.write_stdin({session_id:1518})"), [
    "1518"
  ]);
});
test("navigation exposes reverse links and missing or ambiguous evidence", () => {
  const call = {
    id: "1",
    threadId: "a",
    kind: "call",
    toolName: "exec",
    arguments: "tools.write_stdin({session_id:123})"
  };
  const shell = { id: "2", threadId: "a", kind: "shell", processId: "123" };
  const index = processNavigation([call, shell]);

  assert.equal(index.get("1").processReferences[0].eventId, "2");
  assert.equal(index.get("2").processBackReferences[0].eventId, "1");
  assert.match(processNavigation([call]).get("1").processNotes[0], /not found/);
  assert.match(processNavigation([call, shell, { ...shell, id: "3" }]).get("1").processNotes[0], /Ambiguous/);
});

test("verified prefix survives a subsequent template literal", () => {
  assert.deepEqual(
    staticProcessIds(
      'text((await tools.write_stdin({session_id:45688,chars:""})).output);await eval(load(""))(`cd ${load("dir")}/core; git status`)'
    ),
    ["45688"]
  );
  assert.deepEqual(
    staticProcessIds("text(`tools.write_stdin({session_id:99}) ${tools.write_stdin({session_id:98})}`)"),
    []
  );
});
