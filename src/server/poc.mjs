// Temporary dependency-free MCP transport probe, not a general MCP SDK.
import { createInterface } from "node:readline";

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
const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>:root{color-scheme:light dark}body{font:14px system-ui;margin:16px}h1{font-size:18px}</style>
<h1>Usage</h1><p>Integration probe loaded.</p><p>No session data is read.</p>
<p id="status">Waiting for host handshake…</p><button id="probe" disabled>Check connection</button><p id="result">Not checked</p>
<script>
const status = document.getElementById("status");
const button = document.getElementById("probe");
const result = document.getElementById("result");
let nextId = 2;
let pending = null;
button.onclick = () => {
  const id = nextId++;
  pending = id;
  result.textContent = "Checking…";
  window.parent.postMessage({jsonrpc:"2.0",id,method:"tools/call",params:{name:"usage_probe",arguments:{}}}, "*");
  setTimeout(() => { if (pending === id) { pending = null; result.textContent = "Direct call timed out."; } }, 5000);
};
window.addEventListener("message", event => {
  if (event.source !== window.parent || event.data?.jsonrpc !== "2.0") return;
  if (pending !== null && event.data.id === pending) {
    pending = null;
    const data = event.data.result?.structuredContent;
    result.textContent = event.data.error || !data?.ok ? "Direct call failed." : "Direct call OK. Thread ID: " + (data.threadId ?? "Unavailable");
    return;
  }
  if (event.data.id !== 1) return;
  if (event.data.error || !event.data.result) { status.textContent = "Host handshake failed."; return; }
  status.textContent = "Host handshake complete.";
  button.disabled = false;
  window.parent.postMessage({jsonrpc:"2.0",method:"ui/notifications/initialized"}, "*");
});
window.parent.postMessage({jsonrpc:"2.0",id:1,method:"ui/initialize",params:{
  protocolVersion:"2026-01-26",appInfo:{name:"Codex Usage probe",version:"0.0.3"},appCapabilities:{}
}}, "*");
</script></html>`;

function dispatch(method, params) {
  switch (method) {
    case "initialize":
      return { protocolVersion: "2025-11-25", capabilities: { tools: {}, resources: {} },
        serverInfo: { name: "codex-usage-probe", version: "0.0.3" } };
    case "ping": return {};
    case "tools/list": return { tools: [tool] };
    case "resources/list": return { resources: [{ uri, name: "Usage probe", mimeType }] };
    case "resources/templates/list": return { resourceTemplates: [] };
    case "resources/read":
      if (params?.uri !== uri) throw { code: -32602, message: "Unknown resource" };
      return { contents: [{ uri, mimeType, text: html }] };
    case "tools/call":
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
  try { send({ jsonrpc: "2.0", id: request.id, result: dispatch(request.method, request.params) }); }
  catch (error) { send({ jsonrpc: "2.0", id: request.id, error: { code: error.code ?? -32603, message: error.code ? error.message : "Internal error" } }); }
}
