import test from "node:test";
import assert from "node:assert/strict";
import { createUsageService } from "../src/server/usage-service.mjs";

test("service lazily creates and reuses collector, routes reload and exposes diagnostics", async () => {
  const calls = [];
  const snapshot = { marker: "snapshot" };
  const models = [{ name: "model" }];
  const collector = {
    async collect() {
      calls.push("collect");

      return snapshot;
    },
    async fullReload() {
      calls.push("reload");

      return snapshot;
    },
    diagnostics() {
      return { scans: 1 };
    }
  };
  const service = createUsageService({
    async loadPipeline() {
      calls.push("load");

      return {
        createIncrementalCollector() {
          calls.push("create");

          return collector;
        },
        queryUsage(value, filters) {
          assert.equal(value, snapshot);
          calls.push(["query", filters]);

          return { available: true, models };
        }
      };
    },
    awareness: {
      async warnings(value, filters) {
        assert.equal(value, models);
        calls.push(["warnings", filters]);

        return ["model"];
      },
      diagnostics() {
        return { status: "available" };
      }
    }
  });

  try {
    assert.deepEqual(await service.read({ scope: "Session", period: "1 hour" }, null), { available: false });
    assert.deepEqual(calls, []);

    const args = { scope: "Session", period: "1 hour" };
    const first = await service.read(args, "thread");

    assert.deepEqual(first.outdatedModels, ["model"]);
    assert.equal(first.debug, undefined);
    assert.deepEqual(calls.slice(0, 4), ["load", "create", "collect", ["query", { ...args, activeId: "thread" }]]);

    const second = await service.read({ ...args, fullReload: true }, "thread");

    assert.equal(calls.filter((c) => c === "create").length, 1);
    assert.equal(calls.filter((c) => c === "reload").length, 1);
    assert.equal(second.debug.scans, 1);
    assert.equal(second.debug.modelAwareness.status, "available");
    assert.equal(second.debug.lifecycle.collectorGeneration, 1);
    assert.equal(second.debug.lifecycle.cacheState, "warm");
  } finally {
    service.dispose();
  }
});

test("unavailable result skips model lookup and collection failure propagates", async () => {
  let fail = false;
  const service = createUsageService({
    async loadPipeline() {
      return {
        createIncrementalCollector: () => ({
          async collect() {
            if (fail) {
              throw new Error("collector failed");
            }

            return {};
          }
        }),
        queryUsage: () => ({ available: false })
      };
    },
    awareness: {
      warnings() {
        assert.fail("unexpected model lookup");
      }
    }
  });

  try {
    const args = { scope: "Global", period: "All time" };

    assert.deepEqual(await service.read(args, null), { available: false });
    fail = true;
    await assert.rejects(service.read(args, null), /collector failed/);
  } finally {
    service.dispose();
  }
});
