import { readFile, writeFile, mkdir } from "node:fs/promises";
import ts from "typescript";
import { buildVersion } from "./release-version.mjs";
import { generatePalette } from "./palette.mjs";
import { scopes, periods, refreshOptions, defaults } from "../src/shared/usage-config.mjs";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");
const version = buildVersion(JSON.parse(await read("package.json")).version);

const paths = [
  "src/shared/tool-catalog.mjs",
  "src/ui/dom.mjs",
  "src/ui/chart.mjs",
  "src/ui/renderer.mjs",
  "src/ui/preferences.mjs",
  "src/ui/format.mjs",
  "src/ui/polling.mjs",
  "src/ui/usage-state.mjs",
  "src/ui/execution-syntax.mjs",
  "src/ui/execution-code.mjs",
  "src/ui/execution-format.mjs",
  "src/ui/execution-pages.mjs",
  "src/ui/execution-display.mjs",
  "src/ui/execution-navigation.mjs",
  "src/ui/execution-event-detail.mjs",
  "src/ui/execution-card.mjs",
  "src/ui/execution-root-renderer.mjs",
  "src/ui/execution-child-renderer.mjs",
  "src/ui/execution-order.mjs",
  "src/ui/execution-filter.mjs",
  "src/ui/execution-event-renderer.mjs",
  "src/ui/execution-controls.mjs",
  "src/ui/execution-target.mjs",
  "src/ui/execution-view-state.mjs",
  "src/ui/execution-view-rendering.mjs",
  "src/ui/execution-view-responses.mjs",
  "src/ui/execution-view-controls.mjs",
  "src/ui/execution-view.mjs",
  "src/ui/app.mjs"
];

const modules = [
  JSON.stringify("src/ui/palette.mjs") +
    ": function(module) { module.exports.palette = " +
    JSON.stringify(generatePalette()) +
    "; }"
];

for (const path of paths) {
  const source = await read(path);
  const dependencies = ts.preProcessFile(source, true, true).importedFiles;

  for (const dependency of dependencies) {
    const target = new URL(dependency.fileName, "https://local.invalid/" + path);
    const id = target.pathname.slice(1);

    if (
      !dependency.fileName.startsWith(".") ||
      target.origin !== "https://local.invalid" ||
      (!paths.includes(id) && id !== "src/ui/palette.mjs")
    ) {
      throw Error("Unbundled UI dependency: " + path + " -> " + dependency.fileName);
    }
  }

  const compiled = ts.transpileModule(source, {
    fileName: path.replace(/\.mjs$/, ".js"),
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;

  modules.push(JSON.stringify(path) + ": function(module, exports, require) {\n" + compiled + "\n}");
}

const script = `(() => {
  const modules = {${modules.join(",\n")}};
  const cache = Object.create(null);

  function load(id) {
    if (cache[id]) return cache[id].exports;
    if (!Object.hasOwn(modules, id)) throw Error("Unknown UI module: " + id);
    const module = { exports: {} };
    cache[id] = module;
    modules[id](module, module.exports, specifier => {
      const path = new URL(specifier, "https://local.invalid/" + id).pathname.slice(1);
      return load(path);
    });
    return module.exports;
  }

  load("src/ui/app.mjs");
})();`;

const css = await read("src/ui/styles.css");
const template = await read("src/ui/index.html");

if (/<\/script/i.test(script) || /<\/style/i.test(css)) {
  throw Error("Unsafe inline asset");
}

const option = (value, label, selected) => `<option value="${value}"${selected ? " selected" : ""}>${label}</option>`;
const stylesheet = /<link rel="stylesheet" href="\.\/styles\.css"\s*\/?>/;
const application = '<script type="module" src="./app.mjs"></script>';

for (const placeholder of [
  "<!-- SCOPE_OPTIONS -->",
  "<!-- PERIOD_OPTIONS -->",
  "<!-- REFRESH_OPTIONS -->",
  application
]) {
  if (!template.includes(placeholder)) {
    throw Error("Missing UI template placeholder: " + placeholder);
  }
}

if (!stylesheet.test(template)) {
  throw Error("Missing UI stylesheet placeholder");
}

const html = template
  .replace("<!-- SCOPE_OPTIONS -->", scopes.map((s) => option(s, s, s === defaults.scope)).join(""))
  .replace(
    "<!-- PERIOD_OPTIONS -->",
    periods.map((p) => option(p.label, p.label, p.label === defaults.period)).join("")
  )
  .replace(
    "<!-- REFRESH_OPTIONS -->",
    refreshOptions.map((r) => option(r.value, r.label, r.value === defaults.refresh)).join("")
  )
  .replace(stylesheet, () => "<style>\n" + css + "</style>")
  .replace(application, () => "<script>\n" + script + "</script>")
  .replaceAll("__VERSION__", version)
  .replaceAll("__DISPLAY_VERSION__", version === "0.0.0-local" ? "local" : "v" + version);

await mkdir(new URL("dist/ui/", root), { recursive: true });
await writeFile(new URL("dist/ui/index.html", root), html);
