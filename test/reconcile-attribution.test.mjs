import test from "node:test";
import assert from "node:assert/strict";
import { reconcileSessions } from "../src/collector/session-metadata.mjs";
test("duplicate copies merge model evidence without duplicating usage", () => {
  const stream = (model) => ({
    metadata: { id: "a" },
    gaps: 0,
    events: [
      { sessionId: "a", timestamp: 1, model, tokens: { input: 10, cached: 0, output: 0, reasoning: 0, total: 10 } }
    ]
  });

  for (const [models, expected] of [
    [[undefined, "m"], "m"],
    [["m", "n"], undefined]
  ]) {
    const result = reconcileSessions(models.map(stream));

    assert.equal(result.events.length, 1);
    assert.equal(result.events[0].tokens.total, 10);
    assert.equal(result.events[0].model, expected);
  }
});
