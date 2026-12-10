import { createIdleResource } from "./idle-resource.mjs";
import { createModelAwareness } from "./model-awareness.mjs";

export function createUsageService({
  loadPipeline = () => import("./usage-pipeline.mjs"),
  awareness = createModelAwareness()
} = {}) {
  let lifecycle;

  return {
    async read(args, activeId) {
      if (!activeId && args.scope !== "Global") return { available: false };

      const { createIncrementalCollector, queryUsage } = await loadPipeline();
      lifecycle ??= createIdleResource(createIncrementalCollector);

      const data = await lifecycle.use(async collector => {
        const snapshot = await (args.fullReload ? collector.fullReload() : collector.collect());
        const result = queryUsage(snapshot, { ...args, activeId });

        if (result.available) result.outdatedModels = await awareness.warnings(result.models, args);
        if (args.debug || args.fullReload) {
          result.debug = { ...collector.diagnostics(), modelAwareness: awareness.diagnostics() };
        }
        return result;
      });

      if (data.debug) data.debug.lifecycle = { pid: process.pid, ...lifecycle.diagnostics() };
      return data;
    },
    dispose() {
      lifecycle?.dispose();
    }
  };
}
