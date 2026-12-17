import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { resolve, dirname, relative, sep } from "node:path";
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

function sourceFiles(directory) {
  const files = [];

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);

    if (entry.isDirectory()) {
      files.push(...sourceFiles(path));
    } else if (entry.isFile() && /\.(mjs|ts)$/.test(entry.name)) {
      files.push(path);
    }
  }

  return files;
}

test("production imports respect layer boundaries and have no cycles", () => {
  const graph = new Map();

  for (const layer of Object.keys(allowed)) {
    const dir = resolve(root, "src", layer);

    for (const file of sourceFiles(dir)) {
      const ast = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
      const edges = [];

      function visit(node) {
        let spec;

        if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
          spec = node.moduleSpecifier;
        }

        if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
          spec = node.arguments[0];
        }

        if (spec && ts.isStringLiteral(spec) && spec.text.startsWith(".")) {
          let target = resolve(dirname(file), spec.text);

          target = target.replace(resolve(root, "dist/src/core"), resolve(root, "src/core")).replace(/\.js$/, ".ts");
          const targetLayer = relative(resolve(root, "src"), target).split(sep)[0];

          assert.ok(allowed[layer].includes(targetLayer), file + " -> " + target);
          edges.push(target);
        }

        ts.forEachChild(node, visit);
      }
      visit(ast);
      graph.set(file, edges);
    }
  }

  const visiting = new Set(),
    visited = new Set();

  function walk(file) {
    assert.ok(graph.has(file), "Missing module: " + file);
    assert.ok(!visiting.has(file), "Dependency cycle: " + file);

    if (visited.has(file)) {
      return;
    }

    visiting.add(file);

    for (const target of graph.get(file)) {
      walk(target);
    }

    visiting.delete(file);
    visited.add(file);
  }

  for (const file of graph.keys()) {
    walk(file);
  }
});
