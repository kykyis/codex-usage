// Temporary dependency-free MCP transport probe, not a general MCP SDK.
import { createInterface } from "node:readline";
import { readFileSync } from "node:fs";
import { createIdleResource } from "./idle-resource.mjs";
import { createModelAwareness } from "./model-awareness.mjs";
const awareness = createModelAwareness();

// Source layout: src/server; installed layout: dist.
const packageUrl = new URL(import.meta.url.endsWith("/dist/server.mjs") ? "../package.json" : "../../package.json", import.meta.url);
const { version } = JSON.parse(readFileSync(packageUrl, "utf8"));
if (typeof version !== "string" || !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version)) throw new Error("Invalid package version");

const uri = "ui://codex-usage/probe";
const mimeType = "text/html;profile=mcp-app";
const tool = {
  name: "usage_probe",
  title: "Usage",
  description: "Open the local integration probe.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true },
  _meta: {
    ui: { resourceUri: uri, visibility: ["app"] },
    "openai/ui": { entrypoints: [{ type: "thread" }] },
  },
};
const html = readFileSync(new URL("../../dist/ui/index.html", import.meta.url), "utf8");

let lifecycle;
const statsTool = {name:"usage_stats",description:"Read local usage statistics",inputSchema:{type:"object",properties:{scope:{enum:["Session","Project","Global"]},period:{enum:["1 hour","3 hours","12 hours","24 hours","7 days","30 days","1 year","All time"]},debug:{type:"boolean"},fullReload:{type:"boolean"}},required:["scope","period"],additionalProperties:false},annotations:{readOnlyHint:true},_meta:{ui:{visibility:["app"]}}};
async function dispatch(method, params) {
  switch (method) {
    case "initialize":
      return { protocolVersion: "2025-11-25", capabilities: { tools: {}, resources: {} },
        serverInfo: { name: "codex-usage-probe", version } };
    case "ping": return {};
    case "tools/list": return { tools: [tool,statsTool] };
    case "resources/list": return { resources: [{ uri, name: "Usage probe", mimeType }] };
    case "resources/templates/list": return { resourceTemplates: [] };
    case "resources/read":
      if (params?.uri !== uri) throw { code: -32602, message: "Unknown resource" };
      return { contents: [{ uri, mimeType, text: html }] };
    case "tools/call":
      if(params?.name===statsTool.name){const a=params.arguments; if(!a||typeof a!=="object"||Array.isArray(a)||Object.keys(a).some(k=>!["scope","period","debug","fullReload"].includes(k))||["debug","fullReload"].some(k=>Object.hasOwn(a,k)&&typeof a[k]!=="boolean")||!statsTool.inputSchema.properties.scope.enum.includes(a.scope)||!statsTool.inputSchema.properties.period.enum.includes(a.period))throw {code:-32602,message:"Invalid arguments"}; const activeId=[params._meta?.threadId,params._meta?.thread_id].find(v=>typeof v==="string"&&v.length>0&&v.length<=256); if(!activeId&&a.scope!=="Global")return {content:[{type:"text",text:"Usage unavailable"}],structuredContent:{available:false}}; const {createIncrementalCollector,queryUsage}=await import("./usage-pipeline.mjs");lifecycle??=createIdleResource(createIncrementalCollector);const data=await lifecycle.use(async collector=>{const data=queryUsage(await (a.fullReload?collector.fullReload():collector.collect()),{...a,activeId});if(data.available)data.outdatedModels=await awareness.warnings(data.models,a);if(a.debug||a.fullReload)data.debug={...collector.diagnostics(),modelAwareness:awareness.diagnostics()};return data});if(data.debug)data.debug.lifecycle={pid:process.pid,...lifecycle.diagnostics()};return {content:[{type:"text",text:"Local usage preview"}],structuredContent:data};}

      if (params?.name !== tool.name || (params.arguments !== undefined &&
        (!params.arguments || typeof params.arguments !== "object" || Array.isArray(params.arguments) ||
         Object.keys(params.arguments).length !== 0))) {
        throw { code: -32602, message: "Invalid tool or arguments" };
      }
      { const meta = params._meta;
        const threadId = [meta?.threadId, meta?.thread_id].find(value => typeof value === "string" && value.length > 0 && value.length <= 256) ?? null;
        return { content: [{ type: "text", text: "Integration probe ready." }], structuredContent: { ok: true, threadId } }; }
    default: throw { code: -32601, message: "Method not found" };
  }
}
function send(message) { process.stdout.write(JSON.stringify(message) + "\n"); }
for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  let request;
  try { request = JSON.parse(line); }
  catch { send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }); continue; }
  if (!request || request.jsonrpc !== "2.0" || typeof request.method !== "string") {
    send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } }); continue;
  }
  if (!Object.hasOwn(request, "id")) continue;
  try { send({ jsonrpc: "2.0", id: request.id, result: await dispatch(request.method, request.params) }); }
  catch (error) { send({ jsonrpc: "2.0", id: request.id, error: { code: error.code ?? -32603, message: error.code ? error.message : "Internal error" } }); }
}

lifecycle?.dispose();
