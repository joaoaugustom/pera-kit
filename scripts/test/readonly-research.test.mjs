import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const MODELS_JSON = join(REPO_ROOT, "orca", "models.json");
const T3_MODELS_TS = join(REPO_ROOT, "t3", "workflows", "lib", "models.ts");
const PERA_MODEL_SCRIPT = join(REPO_ROOT, "orca", "bin", "pera-model.mjs");

const tmpDirs = [];
function makeTmp(prefix = "pera-rr-test-") {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

after(() => {
  for (const dir of tmpDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("orca/models.json defines 10 canonical profiles with readonlyResearch exclusive to antigravity", () => {
  const raw = readFileSync(MODELS_JSON, "utf8");
  const data = JSON.parse(raw);
  const names = Object.keys(data.profiles ?? {});
  assert.equal(names.length, 10);
  assert.match(data.description, /10 perfis/);

  const rr = data.profiles.readonlyResearch;
  assert.ok(rr, "readonlyResearch must exist");
  assert.deepEqual(rr.active, {
    agent: "antigravity",
    model: "gemini-helium",
    effort: "high",
  });
  assert.deepEqual(Object.keys(rr.alternatives ?? {}), ["antigravity"]);
  assert.deepEqual(rr.alternatives.antigravity, rr.active);
});

test("pera-model.mjs list and get expose readonlyResearch as 10th profile", () => {
  const listRes = spawnSync(process.execPath, [PERA_MODEL_SCRIPT, "list", "--json"], {
    encoding: "utf8",
    env: { ...process.env, PERA_MODELS_PATH: MODELS_JSON },
  });
  assert.equal(listRes.status, 0, listRes.stderr || listRes.stdout);
  const rows = JSON.parse(listRes.stdout);
  assert.equal(rows.length, 10);
  const rr = rows.find((r) => r.profile === "readonlyResearch");
  assert.ok(rr);
  assert.equal(rr.agent, "antigravity");
  assert.equal(rr.model, "gemini-helium");
  assert.equal(rr.effort, "high");

  const getRes = spawnSync(
    process.execPath,
    [PERA_MODEL_SCRIPT, "get", "readonlyResearch", "--json"],
    {
      encoding: "utf8",
      env: { ...process.env, PERA_MODELS_PATH: MODELS_JSON },
    },
  );
  assert.equal(getRes.status, 0, getRes.stderr || getRes.stdout);
  const info = JSON.parse(getRes.stdout);
  assert.equal(info.profile, "readonlyResearch");
  assert.equal(info.agent, "antigravity");
  assert.equal(info.model, "gemini-helium");
  assert.equal(info.effort, "high");
  assert.equal(info.orcaFlags, "--agent antigravity --model gemini-helium --effort high");
});

test("pera-model.mjs switch-all protects readonlyResearch including --force, --dry-run, and reports skipped", () => {
  const dir = makeTmp("pera-rr-switch-all-");
  const modelsPath = join(dir, "models.json");
  const sourceRaw = readFileSync(MODELS_JSON, "utf8");
  writeFileSync(modelsPath, sourceRaw, "utf8");

  const env = { ...process.env, PERA_MODELS_PATH: modelsPath };

  // dry-run text output reports readonlyResearch in skipped/protected
  const dryText = spawnSync(
    process.execPath,
    [PERA_MODEL_SCRIPT, "switch-all", "claude", "--dry-run"],
    { encoding: "utf8", env },
  );
  assert.equal(dryText.status, 0, dryText.stderr || dryText.stdout);
  assert.match(dryText.stdout, /readonlyResearch/);
  assert.match(dryText.stdout, /protegido de switch-all/);
  assert.equal(readFileSync(modelsPath, "utf8"), sourceRaw);

  // --force --json with antigravity ALSO skips readonlyResearch
  const forceAnti = spawnSync(
    process.execPath,
    [PERA_MODEL_SCRIPT, "switch-all", "antigravity", "--force", "--json"],
    { encoding: "utf8", env },
  );
  assert.equal(forceAnti.status, 0, forceAnti.stderr || forceAnti.stdout);
  const forceAntiJson = JSON.parse(forceAnti.stdout);
  assert.ok(forceAntiJson.skipped.includes("readonlyResearch"));
  assert.ok(!forceAntiJson.switched.some((s) => s.profile === "readonlyResearch"));

  // Mutate readonlyResearch active in temp copy to prove switch-all never overwrites it even with --force
  const mutated = JSON.parse(readFileSync(modelsPath, "utf8"));
  mutated.profiles.readonlyResearch.active = {
    agent: "antigravity",
    model: "sentinel-model",
    effort: "high",
  };
  writeFileSync(modelsPath, JSON.stringify(mutated, null, 2) + "\n", "utf8");

  const forceClaude = spawnSync(
    process.execPath,
    [PERA_MODEL_SCRIPT, "switch-all", "claude", "--force", "--json"],
    { encoding: "utf8", env },
  );
  assert.equal(forceClaude.status, 0, forceClaude.stderr || forceClaude.stdout);
  const forceClaudeJson = JSON.parse(forceClaude.stdout);
  assert.ok(forceClaudeJson.skipped.includes("readonlyResearch"));
  assert.ok(!forceClaudeJson.switched.some((s) => s.profile === "readonlyResearch"));

  const afterData = JSON.parse(readFileSync(modelsPath, "utf8"));
  assert.equal(afterData.profiles.readonlyResearch.active.model, "sentinel-model");
});

test("t3/workflows/lib/models.ts defines 10 profiles including readonlyResearch exclusive to antigravity", () => {
  const ts = readFileSync(T3_MODELS_TS, "utf8");
  assert.match(ts, /10 perfis/);
  assert.match(
    ts,
    /readonlyResearch:\s*\{\s*instanceId:\s*"antigravity",\s*model:\s*"gemini-helium",\s*options:\s*\[\{\s*id:\s*"thought_level",\s*value:\s*"high"\s*\}\],?\s*\}/,
  );
});
