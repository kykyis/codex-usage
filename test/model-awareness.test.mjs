import test from "node:test";
import assert from "node:assert/strict";
import { outdatedModels, parseCatalog, createModelAwareness, readCatalog } from "../src/server/model-awareness.mjs";
import { mkdtemp, writeFile, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const slugs = [
  "gpt-6.2-sol",
  "gpt-6.1-sol",
  "gpt-6-sol",
  "gpt-5.6-sol",
  "gpt-6.2-astra",
  "gpt-6-astra",
  "gpt-6-luna",
  "gpt-5.6-luna",
  "gpt-6.1-terra",
  "gpt-5.6-terra",
  "gpt-reserve",
  "codex-auto-review"
];
const catalog = slugs.map((slug) => ({
  slug,
  visibility: slug.startsWith("gpt-5.6") && !slug.endsWith("luna") ? "hide" : "list",
  upgrade: null
}));
const models = slugs.map((name) => ({ name })),
  filters = { scope: "Session", period: "7 days" };
const expected = ["gpt-6.1-sol", "gpt-6-sol", "gpt-5.6-sol", "gpt-6-astra", "gpt-5.6-luna", "gpt-5.6-terra"];

test("real catalog versions, no upgrade required", () => {
  assert.deepEqual(outdatedModels(models, catalog, filters), expected);
  assert.deepEqual(
    outdatedModels(
      [{ name: "gpt-6-sol" }],
      [
        { slug: "gpt-7-sol", visibility: "hide" },
        { slug: "gpt-7-luna", visibility: "list" }
      ],
      filters
    ),
    []
  );

  for (const f of [
    { scope: "Global", period: "1 hour" },
    { scope: "Session", period: "All time" },
    { scope: "Project", period: "7 days" }
  ]) {
    assert.deepEqual(outdatedModels(models, catalog, f), []);
  }
});
test("freshness and duplicate rejection", () => {
  const now = Date.now(),
    raw = { fetched_at: new Date(now).toISOString(), models: catalog };

  assert.equal(parseCatalog(raw, now).models.length, 12);
  assert.equal(parseCatalog(raw, now + 3600000), null);
  assert.equal(parseCatalog(raw, now - 1), null);
  assert.equal(parseCatalog({ ...raw, models: [...catalog, catalog[0]] }, now), null);
});
test("cache expiry and diagnostics", async () => {
  let time = 100,
    calls = 0;
  const a = createModelAwareness(
    async () => (++calls === 1 ? { models: catalog, expires: time + 3600000 } : null),
    () => time
  );

  assert.deepEqual(await a.warnings(models, filters), expected);
  assert.deepEqual(await a.warnings(models, filters), expected);
  assert.equal(calls, 1);
  time += 3600001;
  assert.deepEqual(await a.warnings(models, filters), []);
  assert.equal(a.diagnostics().status, "unavailable-or-stale");
});
test("local file only; symlink rejected", async () => {
  const dir = await mkdtemp(join(tmpdir(), "usage-catalog-"));

  try {
    const raw = JSON.stringify({ fetched_at: new Date().toISOString(), models: catalog });

    await writeFile(join(dir, "other.json"), raw);
    await symlink(join(dir, "other.json"), join(dir, "models_cache.json"));
    assert.equal(await readCatalog(dir), null);
    await rm(join(dir, "models_cache.json"));
    await writeFile(join(dir, "models_cache.json"), raw);
    assert.equal((await readCatalog(dir)).models.length, 12);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("class maximum is independent of catalog order and never flags newer usage", () => {
  assert.deepEqual(outdatedModels(models, [...catalog].reverse(), filters), expected);
  assert.deepEqual(
    outdatedModels([{ name: "gpt-7-sol" }, { name: "gpt-6.2-sol" }, { name: "gpt-6.0-luna" }], catalog, filters),
    []
  );
  assert.deepEqual(
    outdatedModels(
      [{ name: "gpt-6.1-sol" }],
      [
        { slug: "gpt-6.2-sol", visibility: "hide" },
        { slug: "gpt-6-sol", visibility: "list" }
      ],
      filters
    ),
    []
  );
});
