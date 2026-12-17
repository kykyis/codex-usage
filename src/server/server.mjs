import { readFileSync } from "node:fs";
import { createExecutionService } from "./execution-service.mjs";
import { createUsageService } from "./usage-service.mjs";
import { createUiResource } from "./ui-resource.mjs";
import { createDispatcher } from "./mcp-dispatcher.mjs";
import { serve } from "./mcp-transport.mjs";

export async function main() {
  const { version } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));

  if (typeof version !== "string" || !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error("Invalid package version");
  }

  const ui = createUiResource();
  const usage = createUsageService();
  const execution = createExecutionService();

  try {
    await serve(createDispatcher({ version, usage, ui, execution }));
  } finally {
    usage.dispose();
    execution.dispose();
  }
}
