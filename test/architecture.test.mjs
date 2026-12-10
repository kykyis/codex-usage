import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { resolve, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const allowed = {
  core: ["core"],
  collector: ["collector", "core", "shared"],
  server: ["server", "collector", "core", "shared"],
  ui: ["ui", "shared"],
  shared: ["shared"]
};

test("production imports respect layer boundaries and have no cycles", () => {
  const graph = new Map();
  for (const layer of Object.keys(allowed)) {
    const dir = resolve(root, "src", layer);
    for (const name of readdirSync(dir).filter(n => /\.(mjs|ts)$/.test(n))) {
      const file = resolve(dir, name);
      const ast = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
      const edges = [];
      function visit(node) {
        let spec;
        if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) spec = node.moduleSpecifier;
        if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) spec = node.arguments[0];
        if (spec && ts.isStringLiteral(spec) && spec.text.startsWith(".")) {
          let target = resolve(dirname(file), spec.text);
          target = target.replace(resolve(root, "dist/src/core"), resolve(root, "src/core")).replace(/\.js$/, ".ts");
          const targetLayer = relative(resolve(root, "src"), target).split("/")[0];
          assert.ok(allowed[layer].includes(targetLayer), file + " -> " + target);
          edges.push(target);
        }
        ts.forEachChild(node, visit);
      }
      visit(ast);
      graph.set(file, edges);
    }
  }
  const visiting = new Set(), visited = new Set();
  function walk(file) {
    assert.ok(graph.has(file), "Missing module: " + file);
    assert.ok(!visiting.has(file), "Dependency cycle: " + file);
    if (visited.has(file)) return;
    visiting.add(file);
    for (const target of graph.get(file)) walk(target);
    visiting.delete(file);
    visited.add(file);
  }
  for (const file of graph.keys()) walk(file);
});
