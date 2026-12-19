import { buildVersion } from "./release-version.mjs";
import { cp, mkdir, readFile, writeFile, rm, readdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { resolve, join } from "node:path";
const root = resolve(import.meta.dirname, "..");
const out = join(root, "release-package");
const plugin = join(out, "plugins/codex-usage");
const read = async (p) => JSON.parse(await readFile(p, "utf8"));
const write = (p, value) => writeFile(p, JSON.stringify(value, null, 2) + "\n");
const pkg = await read(join(root, "package.json"));
const version = buildVersion(pkg.version);
const sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();

await rm(out, { recursive: true, force: true });
await mkdir(join(plugin, "src/server"), { recursive: true });
await mkdir(join(plugin, "src/collector"), { recursive: true });
await mkdir(join(plugin, "dist/src/collector"), { recursive: true });
await mkdir(join(plugin, "src/shared"), { recursive: true });
await mkdir(join(plugin, "dist/src/shared"), { recursive: true });
await mkdir(join(plugin, "dist/src/core"), { recursive: true });
await cp(join(root, "dist/ui"), join(plugin, "dist/ui"), { recursive: true });
await mkdir(join(plugin, ".codex-plugin"), { recursive: true });
await mkdir(join(out, ".agents/plugins"), { recursive: true });
async function copyModules(source, destination, extension) {
  for (const entry of await readdir(source, { withFileTypes: true })) {
    const from = join(source, entry.name);
    const to = join(destination, entry.name);

    if (entry.isDirectory()) {
      await mkdir(to, { recursive: true });
      await copyModules(from, to, extension);
    } else if (entry.isFile() && entry.name.endsWith(extension)) {
      await cp(from, to);
    }
  }
}

await copyModules(join(root, "src/collector"), join(plugin, "src/collector"), ".mjs");
await copyModules(join(root, "dist/src/collector"), join(plugin, "dist/src/collector"), ".js");
await copyModules(join(root, "src/server"), join(plugin, "src/server"), ".mjs");
await copyModules(join(root, "dist/src/core"), join(plugin, "dist/src/core"), ".js");
await copyModules(join(root, "src/shared"), join(plugin, "src/shared"), ".mjs");
await copyModules(join(root, "dist/src/shared"), join(plugin, "dist/src/shared"), ".js");
const manifest = await read(join(root, "plugins/codex-usage/.codex-plugin/plugin.json"));

manifest.version = version;
await write(join(plugin, ".codex-plugin/plugin.json"), manifest);
await write(join(plugin, "package.json"), {
  name: pkg.name,
  version: version,
  private: true,
  type: "module",
  engines: pkg.engines
});
const mcp = await read(join(root, "plugins/codex-usage/.mcp.json"));

await write(join(plugin, ".mcp.json"), mcp);
await cp(join(root, ".agents/plugins/marketplace.json"), join(out, ".agents/plugins/marketplace.json"));
await write(join(out, "release-metadata.json"), { version: version, sourceSha: sha });
await writeFile(
  join(out, "README.md"),
  "# Codex Usage " +
    version +
    "\n\nSource: https://github.com/kykyis/codex-usage/commit/" +
    sha +
    "\n\n" +
    (await readFile(join(root, "README.md"), "utf8")) +
    "\n" +
    (await readFile(join(root, "DEBUG.md"), "utf8"))
);
