import { cp, mkdir, readFile, writeFile, rm, readdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { resolve, join } from "node:path";
const root = resolve(import.meta.dirname, "..");
const out = join(root, "release-package");
const plugin = join(out, "plugins/codex-usage");
const read = async p => JSON.parse(await readFile(p, "utf8"));
const write = (p, value) => writeFile(p, JSON.stringify(value, null, 2)+"\n");
const pkg = await read(join(root,"package.json"));
if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(pkg.version)) throw Error("Expected stable SemVer");
const sha = execFileSync("git", ["rev-parse","HEAD"], {cwd:root,encoding:"utf8"}).trim();
await rm(out,{recursive:true,force:true});
await mkdir(join(plugin,"src/server"),{recursive:true});
await cp(join(root,"src/collector"),join(plugin,"src/collector"),{recursive:true});
await cp(join(root,"src/shared"),join(plugin,"src/shared"),{recursive:true});
await cp(join(root,"src/ui"),join(plugin,"src/ui"),{recursive:true});
await mkdir(join(plugin,"dist/src/core"),{recursive:true});
await cp(join(root,"dist/ui"),join(plugin,"dist/ui"),{recursive:true});
await mkdir(join(plugin,".codex-plugin"),{recursive:true});
await mkdir(join(out,".agents/plugins"),{recursive:true});
for (const name of await readdir(join(root,"src/server"))) {
  if (name.endsWith(".mjs") && name !== "poc.mjs") await cp(join(root,"src/server",name),join(plugin,"src/server",name));
}
for (const name of await readdir(join(root,"dist/src/core"))) {
  if (name.endsWith(".js")) await cp(join(root,"dist/src/core",name),join(plugin,"dist/src/core",name));
}
const manifest = await read(join(root,"plugins/codex-usage/.codex-plugin/plugin.json"));
manifest.version = pkg.version;
await write(join(plugin,".codex-plugin/plugin.json"),manifest);
await write(join(plugin,"package.json"),{name:pkg.name,version:pkg.version,private:true,type:"module",engines:pkg.engines});
const mcp = await read(join(root,"plugins/codex-usage/.mcp.json"));
mcp.mcpServers["codex-usage"].args=["./src/server/live-preview.mjs"];
await write(join(plugin,".mcp.json"),mcp);
await cp(join(root,".agents/plugins/marketplace.json"),join(out,".agents/plugins/marketplace.json"));
await write(join(out,"release-metadata.json"),{version:pkg.version,sourceSha:sha});
await writeFile(join(out,"README.md"),"# Codex Usage "+pkg.version+"\n\nSource: https://github.com/kykyis/codex-usage/commit/"+sha+"\n\n"+await readFile(join(root,"README.md"),"utf8")+"\n"+await readFile(join(root,"DEBUG.md"),"utf8"));
