import test from "node:test";
import assert from "node:assert/strict";
import { createPolling } from "../src/ui/polling.mjs";
function fixture() {
  let id = 0,
    scope = "Session",
    timeouts = 0;
  const intervals = new Map(),
    watches = new Map(),
    sent = [],
    results = [];
  const clock = {
    setInterval(fn) {
      intervals.set(++id, fn);

      return id;
    },
    clearInterval(i) {
      intervals.delete(i);
    },
    setTimeout(fn) {
      watches.set(++id, fn);

      return id;
    },
    clearTimeout(i) {
      watches.delete(i);
    }
  };
  const p = createPolling({
    clock,
    snapshot: () => ({ scope }),
    send: (r) => sent.push(r),
    onTimeout: () => timeouts++,
    onResult: (r, m) => results.push([r, m])
  });

  return {
    p,
    intervals,
    watches,
    sent,
    results,
    scope: (v) => (scope = v),
    timeouts: () => timeouts,
    reply: () => p.receive({ id: sent.at(-1).id })
  };
}
test("visibility, Sleep and explicit refresh coalescing", () => {
  const f = fixture(),
    { p, intervals, sent } = f;

  p.setInterval(5000);
  assert.equal(intervals.size, 0);
  p.connect();
  assert.equal(sent.length, 1);
  assert.equal(intervals.size, 1);
  p.setVisible(false);
  assert.equal(intervals.size, 0);
  f.reply();
  p.setVisible(true);
  assert.equal(sent.length, 2);
  p.refresh();
  f.scope("Global");
  p.setInterval(0);
  assert.equal(intervals.size, 0);
  f.reply();
  assert.equal(sent.length, 3);
  assert.equal(sent.at(-1).scope, "Global");
  f.reply();
  p.setInterval(5000);
  assert.equal(sent.length, 4);

  for (const fn of intervals.values()) {
    fn();
  }

  assert.equal(sent.length, 4);
});
test("watchdog never overlaps, late response restores polling", () => {
  const f = fixture(),
    { p, intervals, watches, sent } = f;

  p.setInterval(5000);
  p.connect();
  [...watches.values()][0]();
  assert.equal(f.timeouts(), 1);
  assert.equal(intervals.size, 0);
  p.refresh();
  assert.equal(sent.length, 1);
  p.receive({ id: 999 });
  assert.equal(sent.length, 1);
  f.reply();
  assert.equal(sent.length, 2);
  assert.equal(intervals.size, 1);
  p.suspend();
  assert.equal(intervals.size, 0);
  assert.equal(watches.size, 0);
  f.reply();
  p.resume();
  assert.equal(sent.length, 3);
});
