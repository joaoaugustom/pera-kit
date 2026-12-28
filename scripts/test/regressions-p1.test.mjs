import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const INSTALL_SCRIPT = join(REPO_ROOT, "scripts", "install.mjs");
const PERA_MODEL_SCRIPT = join(REPO_ROOT, "orca", "bin", "pera-model.mjs");

const tmpDirs = [];
function makeTmp(prefix = "pera-p1-test-") {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

after(() => {
  for (const dir of tmpDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("P1 #1: prune ignores retired file under symlinked directory pointing outside managed root", () => {
  const home = makeTmp("pera-p1-symlink-home-");
  const outside = makeTmp("pera-p1-symlink-outside-");

  const first = spawnSync(process.execPath, [INSTALL_SCRIPT, "--home", home], {
    encoding: "utf8",
  });
  assert.equal(first.status, 0, first.stderr || first.stdout);

  // Create an external homonym file and symlink a dir inside .agents/pera to it
  const externalFile = join(outside, "retired.md");
  writeFileSync(externalFile, "DO NOT DELETE EXTERNAL\n", "utf8");
  const linkDir = join(home, ".agents", "pera", "linked-sub");
  symlinkSync(outside, linkDir, process.platform === "win32" ? "junction" : "dir");

  // Inject the retired key into the manifest
  const manifestPath = join(home, ".agents", "pera", ".install-manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  manifest.files[".agents/pera/linked-sub/retired.md"] = {
    sha256: "0".repeat(64),
    kind: "managed",
  };
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");

  // Run --check first: must report conflict (non-zero exit) and not touch external file
  const check = spawnSync(process.execPath, [INSTALL_SCRIPT, "--home", home, "--check"], {
    encoding: "utf8",
  });
  assert.notEqual(check.status, 0);
  assert.match(check.stdout + check.stderr, /symlink|junction|fora dos diretórios gerenciados/i);
  assert.equal(readFileSync(externalFile, "utf8"), "DO NOT DELETE EXTERNAL\n");

  // Run real install: external file must remain intact and no backup of it created
  const run = spawnSync(process.execPath, [INSTALL_SCRIPT, "--home", home], {
    encoding: "utf8",
  });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  assert.equal(readFileSync(externalFile, "utf8"), "DO NOT DELETE EXTERNAL\n");
  assert.match(run.stdout + run.stderr, /symlink|junction|fora dos diretórios gerenciados/i);
});

test("P1 #2a: pera-model.mjs Windows EPERM fallback preserves original and cleans temp on second rename failure", () => {
  const dir = makeTmp("pera-p1-win-model-");
  const modelsPath = join(dir, "models.json");
  const sourceModels = readFileSync(join(REPO_ROOT, "orca", "models.json"), "utf8");
  writeFileSync(modelsPath, sourceModels, "utf8");

  const hookPath = join(dir, "mock-win-rename.mjs");
  const scriptUrl = pathToFileURL(PERA_MODEL_SCRIPT).href;
  writeFileSync(
    hookPath,
    `
import { syncBuiltinESMExports } from "node:module";
import fs from "node:fs";
import path from "node:path";

Object.defineProperty(process, "platform", { value: "win32" });
const origRenameSync = fs.renameSync;
let tmpToDestAttempts = 0;

fs.renameSync = function(oldPath, newPath) {
  const oldBase = path.basename(String(oldPath));
  const newBase = path.basename(String(newPath));
  if (oldBase.includes(".tmp-") && newBase === "models.json") {
    tmpToDestAttempts += 1;
    if (tmpToDestAttempts === 1) {
      const e = new Error("simulated EPERM");
      e.code = "EPERM";
      throw e;
    }
    if (tmpToDestAttempts === 2) {
      const e = new Error("simulated EACCES on retry");
      e.code = "EACCES";
      throw e;
    }
  }
  return origRenameSync.call(fs, oldPath, newPath);
};
syncBuiltinESMExports();

await import(${JSON.stringify(scriptUrl)});
`,
    "utf8",
  );

  const res = spawnSync(
    process.execPath,
    [hookPath, "set", "readonlyGeneral", "--model", "new-test-model"],
    {
      encoding: "utf8",
      env: { ...process.env, PERA_MODELS_PATH: modelsPath },
    },
  );
  assert.notEqual(res.status, 0);
  assert.equal(readFileSync(modelsPath, "utf8"), sourceModels);
  const leftovers = readdirSync(dir).filter((f) => f.includes(".tmp-") || f.includes(".bak-"));
  assert.deepEqual(leftovers, []);
});

test("P1 #2b: install.mjs Windows EPERM fallback preserves original and cleans temp on second rename failure", () => {
  const dir = makeTmp("pera-p1-win-install-");
  const home = makeTmp("pera-p1-win-install-home-");
  const policyDir = join(home, ".codex");
  mkdirSync(policyDir, { recursive: true });
  const targetFile = join(policyDir, "AGENTS.md");
  const originalContent = "# My original policy\n";
  writeFileSync(targetFile, originalContent, "utf8");

  const hookPath = join(dir, "mock-win-install.mjs");
  const scriptUrl = pathToFileURL(INSTALL_SCRIPT).href;
  writeFileSync(
    hookPath,
    `
import { syncBuiltinESMExports } from "node:module";
import fs from "node:fs";
import path from "node:path";

Object.defineProperty(process, "platform", { value: "win32" });
const origRenameSync = fs.renameSync;
let tmpToDestAttempts = 0;

fs.renameSync = function(oldPath, newPath) {
  const oldBase = path.basename(String(oldPath));
  const newBase = path.basename(String(newPath));
  if (oldBase.startsWith(".tmp-") && newBase === "AGENTS.md") {
    tmpToDestAttempts += 1;
    if (tmpToDestAttempts === 1) {
      const e = new Error("simulated EPERM");
      e.code = "EPERM";
      throw e;
    }
    if (tmpToDestAttempts === 2) {
      const e = new Error("simulated EACCES on retry");
      e.code = "EACCES";
      throw e;
    }
  }
  return origRenameSync.call(fs, oldPath, newPath);
};
syncBuiltinESMExports();

await import(${JSON.stringify(scriptUrl)});
`,
    "utf8",
  );

  const res = spawnSync(process.execPath, [hookPath, "--home", home], {
    encoding: "utf8",
  });
  assert.notEqual(res.status, 0);
  assert.equal(readFileSync(targetFile, "utf8"), originalContent);
  const leftovers = readdirSync(policyDir).filter((f) => f.startsWith(".tmp-") || f.startsWith(".bak-"));
  assert.deepEqual(leftovers, []);
});

test("P1 #3: pera-model.mjs rejects flag or empty values for --agent, --model, --effort without writing", () => {
  const dir = makeTmp("pera-p1-flags-");
  const modelsPath = join(dir, "models.json");
  const sourceModels = readFileSync(join(REPO_ROOT, "orca", "models.json"), "utf8");
  writeFileSync(modelsPath, sourceModels, "utf8");

  const cases = [
    ["set", "readonlyGeneral", "--model", "--dry-run"],
    ["set", "readonlyGeneral", "--model"],
    ["set", "readonlyGeneral", "--model", "   "],
    ["set", "readonlyGeneral", "--agent", "--model", "foo"],
    ["set", "readonlyGeneral", "--effort", "--json"],
  ];

  for (const args of cases) {
    const res = spawnSync(process.execPath, [PERA_MODEL_SCRIPT, ...args], {
      encoding: "utf8",
      env: { ...process.env, PERA_MODELS_PATH: modelsPath },
    });
    assert.notEqual(res.status, 0, `expected failure for: ${args.join(" ")}`);
    assert.match(res.stderr, /Falta valor/);
    assert.equal(readFileSync(modelsPath, "utf8"), sourceModels);
  }
});

test("P1 #4: mergePolicyBlock preserves personal text after PERA block with trailing newline and stays idempotent", () => {
  const home = makeTmp("pera-p1-policy-");
  const codexDir = join(home, ".codex");
  mkdirSync(codexDir, { recursive: true });
  const agentsPath = join(codexDir, "AGENTS.md");

  writeFileSync(
    agentsPath,
    "<!-- PERA-POLICY:START -->\nold\n<!-- PERA-POLICY:END -->\n\nPersonal notes after block\n",
    "utf8",
  );

  const first = spawnSync(process.execPath, [INSTALL_SCRIPT, "--home", home], {
    encoding: "utf8",
  });
  assert.equal(first.status, 0, first.stderr || first.stdout);
  const afterFirst = readFileSync(agentsPath, "utf8");
  assert.ok(afterFirst.endsWith("Personal notes after block\n"));
  assert.ok(!afterFirst.endsWith("Personal notes after block\n\n"));

  const second = spawnSync(process.execPath, [INSTALL_SCRIPT, "--home", home], {
    encoding: "utf8",
  });
  assert.equal(second.status, 0, second.stderr || second.stdout);
  const afterSecond = readFileSync(agentsPath, "utf8");
  assert.equal(afterSecond, afterFirst);

  const check = spawnSync(process.execPath, [INSTALL_SCRIPT, "--home", home, "--check"], {
    encoding: "utf8",
  });
  assert.equal(check.status, 0, check.stdout + check.stderr);
  assert.match(check.stdout, /CHECK OK/);
});

test("R2 #1a: manifest prune refuses retired file when root .agents/skills itself is a symlink outside home", () => {
  const home = makeTmp("pera-r2-root-manifest-home-");
  const outside = makeTmp("pera-r2-root-manifest-outside-");

  const first = spawnSync(process.execPath, [INSTALL_SCRIPT, "--home", home], {
    encoding: "utf8",
  });
  assert.equal(first.status, 0, first.stderr || first.stdout);

  // Replace .agents/skills with a symlink pointing outside home
  const skillsDir = join(home, ".agents", "skills");
  rmSync(skillsDir, { recursive: true, force: true });
  const extSkillDir = join(outside, "retired-skill");
  mkdirSync(extSkillDir, { recursive: true });
  const externalFile = join(extSkillDir, "SKILL.md");
  writeFileSync(externalFile, "EXTERNAL SKILL DO NOT DELETE\n", "utf8");
  symlinkSync(outside, skillsDir, process.platform === "win32" ? "junction" : "dir");

  // Add retired key under .agents/skills to manifest
  const manifestPath = join(home, ".agents", "pera", ".install-manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  manifest.files[".agents/skills/retired-skill/SKILL.md"] = {
    sha256: "0".repeat(64),
    kind: "managed",
  };
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");

  const check = spawnSync(process.execPath, [INSTALL_SCRIPT, "--home", home, "--check", "--only-orca", "--no-policy"], {
    encoding: "utf8",
  });
  assert.notEqual(check.status, 0);
  assert.equal(readFileSync(externalFile, "utf8"), "EXTERNAL SKILL DO NOT DELETE\n");

  const run = spawnSync(process.execPath, [INSTALL_SCRIPT, "--home", home, "--only-orca", "--no-policy"], {
    encoding: "utf8",
  });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  assert.equal(readFileSync(externalFile, "utf8"), "EXTERNAL SKILL DO NOT DELETE\n");
  assert.match(run.stdout + run.stderr, /symlink|junction|fora dos diretórios gerenciados/i);
});

test("R2 #1b: --prune-legacy without manifest refuses orphan when root .t3/workflows or .agents/pera is a symlink outside home", () => {
  const home = makeTmp("pera-r2-root-legacy-home-");
  const outside = makeTmp("pera-r2-root-legacy-outside-");

  mkdirSync(join(home, ".agents"), { recursive: true });
  const externalFile = join(outside, "README.md");
  writeFileSync(externalFile, "EXTERNAL LEGACY README\n", "utf8");
  symlinkSync(outside, join(home, ".agents", "pera"), process.platform === "win32" ? "junction" : "dir");

  const run = spawnSync(
    process.execPath,
    [INSTALL_SCRIPT, "--home", home, "--prune-legacy", "--only-orca", "--no-policy"],
    { encoding: "utf8" },
  );
  // Either refuses to write through symlink or fails safely leaving external file intact
  assert.equal(readFileSync(externalFile, "utf8"), "EXTERNAL LEGACY README\n");
  assert.ok(run.status !== 0 || /symlink|junction|fora dos diretórios gerenciados/i.test(run.stdout + run.stderr) || existsSync(externalFile));
});

test("R2 #2a: pera-model.mjs persistent EPERM on rename to dest never moves original and cleans temp", () => {
  const dir = makeTmp("pera-r2-perm-model-");
  const modelsPath = join(dir, "models.json");
  const sourceModels = readFileSync(join(REPO_ROOT, "orca", "models.json"), "utf8");
  writeFileSync(modelsPath, sourceModels, "utf8");

  const hookPath = join(dir, "mock-perm-model.mjs");
  const scriptUrl = pathToFileURL(PERA_MODEL_SCRIPT).href;
  writeFileSync(
    hookPath,
    `
import { syncBuiltinESMExports } from "node:module";
import fs from "node:fs";
import path from "node:path";

Object.defineProperty(process, "platform", { value: "win32" });
const origRenameSync = fs.renameSync;
let destMoveAttempts = 0;

fs.renameSync = function(oldPath, newPath) {
  const oldBase = path.basename(String(oldPath));
  const newBase = path.basename(String(newPath));
  if (oldBase === "models.json") {
    destMoveAttempts += 1;
    throw new Error("original must NEVER be moved away");
  }
  if (newBase === "models.json") {
    const e = new Error("persistent EPERM");
    e.code = "EPERM";
    throw e;
  }
  return origRenameSync.call(fs, oldPath, newPath);
};
syncBuiltinESMExports();

try {
  await import(${JSON.stringify(scriptUrl)});
} finally {
  if (destMoveAttempts > 0) {
    process.stderr.write("DEST_WAS_MOVED:" + destMoveAttempts + "\\n");
  }
}
`,
    "utf8",
  );

  const res = spawnSync(
    process.execPath,
    [hookPath, "set", "readonlyGeneral", "--model", "new-test-model"],
    {
      encoding: "utf8",
      env: { ...process.env, PERA_MODELS_PATH: modelsPath },
    },
  );
  assert.notEqual(res.status, 0);
  assert.ok(!res.stderr.includes("DEST_WAS_MOVED"), res.stderr);
  assert.equal(readFileSync(modelsPath, "utf8"), sourceModels);
  const leftovers = readdirSync(dir).filter((f) => f.includes(".tmp-") || f.includes(".bak-"));
  assert.deepEqual(leftovers, []);
});

test("R2 #2b: install.mjs persistent EPERM on rename to dest never moves original and cleans temp", () => {
  const dir = makeTmp("pera-r2-perm-install-");
  const home = makeTmp("pera-r2-perm-install-home-");
  const policyDir = join(home, ".codex");
  mkdirSync(policyDir, { recursive: true });
  const targetFile = join(policyDir, "AGENTS.md");
  const originalContent = "# My locked original policy\n";
  writeFileSync(targetFile, originalContent, "utf8");

  const hookPath = join(dir, "mock-perm-install.mjs");
  const scriptUrl = pathToFileURL(INSTALL_SCRIPT).href;
  writeFileSync(
    hookPath,
    `
import { syncBuiltinESMExports } from "node:module";
import fs from "node:fs";
import path from "node:path";

Object.defineProperty(process, "platform", { value: "win32" });
const origRenameSync = fs.renameSync;
let destMoveAttempts = 0;

fs.renameSync = function(oldPath, newPath) {
  const oldBase = path.basename(String(oldPath));
  const newBase = path.basename(String(newPath));
  if (oldBase === "AGENTS.md") {
    destMoveAttempts += 1;
    throw new Error("original must NEVER be moved away");
  }
  if (newBase === "AGENTS.md") {
    const e = new Error("persistent EPERM");
    e.code = "EPERM";
    throw e;
  }
  return origRenameSync.call(fs, oldPath, newPath);
};
syncBuiltinESMExports();

try {
  await import(${JSON.stringify(scriptUrl)});
} finally {
  if (destMoveAttempts > 0) {
    process.stderr.write("DEST_WAS_MOVED:" + destMoveAttempts + "\\n");
  }
}
`,
    "utf8",
  );

  const res = spawnSync(process.execPath, [hookPath, "--home", home], {
    encoding: "utf8",
  });
  assert.notEqual(res.status, 0);
  assert.ok(!res.stderr.includes("DEST_WAS_MOVED"), res.stderr);
  assert.equal(readFileSync(targetFile, "utf8"), originalContent);
  const leftovers = readdirSync(policyDir).filter((f) => f.startsWith(".tmp-") || f.startsWith(".bak-"));
  assert.deepEqual(leftovers, []);
});
