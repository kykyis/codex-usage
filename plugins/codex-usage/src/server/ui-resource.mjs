import { readFileSync } from "node:fs";

export const uri = "ui://codex-usage/probe";
export const mimeType = "text/html;profile=mcp-app";

export function createUiResource() {
  const text = readFileSync(new URL("../../dist/ui/index.html", import.meta.url), "utf8");

  return {
    list() {
      return { resources: [{ uri, name: "Usage probe", mimeType }] };
    },
    read() {
      return { contents: [{ uri, mimeType, text }] };
    }
  };
}
