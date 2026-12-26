import test from "node:test";
import assert from "node:assert/strict";
import { createIdleResource } from "../src/server/idle-resource.mjs";
test("lazy ownership, idle boundary, concurrent use and cold recovery", async () => {
  let time = 0,
    next = 0,
    created = 0,
    unrefs = 0;
  const timers = new Map();
  const clock = {
    setTimeout(fn, ms) {
      const id = {
        n: ++next,
        unref() {
          unrefs++;
        }
      };

      timers.set(id, { fn, at: time + ms });

      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    }
  };

  function advance(ms) {
    time += ms;

    for (const [id, t] of timers) {
      if (t.at <= time) {
        timers.delete(id);
        t.fn();
      }
    }
  }
  const life = createIdleResource(() => ({ id: ++created }), { clock, now: () => time });

  assert.equal(created, 0);
  assert.equal(await life.use((r) => r.id), 1);
  assert.equal(timers.size, 1);
  advance(299999);
  assert.equal(life.diagnostics().cacheState, "warm");
  assert.equal(await life.use((r) => r.id), 1);
  advance(1);
  assert.equal(life.diagnostics().cacheState, "warm");
  let finish;
  const pending = life.use(
    (r) =>
      new Promise((resolve) => {
        finish = () => resolve(r.id);
      })
  );

  assert.equal(await life.use((r) => r.id), 1);
  advance(600000);
  assert.equal(timers.size, 0);
  assert.equal(life.diagnostics().cacheState, "active");
  finish();
  assert.equal(await pending, 1);
  advance(300000);
  assert.equal(life.diagnostics().cacheState, "cold");
  assert.equal(life.diagnostics().evictions, 1);
  assert.equal(await life.use((r) => r.id), 2);
  assert.equal(life.diagnostics().collectorGeneration, 2);
  assert.ok(unrefs > 0);
  life.dispose();
  assert.equal(timers.size, 0);
});
