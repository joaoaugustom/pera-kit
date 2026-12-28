import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));

function makeTmp(prefix = "pera-install-test-") {
  return mkdtempSync(join(tmpdir(), prefix));
}

function runInstall(scriptPath, args) {
  const res = spawnSync(process.execPath, [scriptPath, ...args], {
    encoding: "utf8",
  });
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? "",
  };
}

function snapshotDir(rootDir) {
  const hash = createHash("sha256");
  const files = [];
  function walk(dir) {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const full = join(dir, entry.name);
      const rel = relative(rootDir, full).split(sep).join("/");
      if (entry.isDirectory()) {
        hash.update(`D:${rel}\n`);
        walk(full);
      } else if (entry.isFile()) {
        const content = readFileSync(full);
        hash.update(`F:${rel}:${content.length}:`);
        hash.update(content);
        hash.update("\n");
        files.push(rel);
      }
    }
  }
  walk(rootDir);
  return { hash: hash.digest("hex"), files };
}

function cloneKit(destDir) {
  cpSync(REPO_ROOT, destDir, {
    recursive: true,
    filter: (src) => !src.includes(`${sep}.git${sep}`) && !src.endsWith(`${sep}.git`),
  });
  const guidePath = join(destDir, "GUIA-PERA.md");
  if (!existsSync(guidePath)) {
    writeFileSync(guidePath, "# Guia PERA de fixture\n", "utf8");
  }
}

function seedRetiredMappings(home) {
  const firstInstall = runInstall(INSTALL_SCRIPT, ["--home", home]);
  assert.equal(firstInstall.status, 0, firstInstall.stderr || firstInstall.stdout);

  const retired = {
    ".t3/GUIA-PERA-T3CODE.md": "legacy T3 guide\n",
    ".agents/pera/README.md": "legacy Orca readme\n",
  };
  const manifestPath = join(home, ".agents", "pera", ".install-manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  for (const [rel, content] of Object.entries(retired)) {
    const parts = rel.split("/");
    const absPath = join(home, ...parts);
    mkdirSync(join(home, ...parts.slice(0, -1)), { recursive: true });
    writeFileSync(absPath, content, "utf8");
    manifest.files[rel] = {
      sha256: createHash("sha256").update(content).digest("hex"),
      kind: "managed",
    };
  }
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return Object.keys(retired);
}

function hasBackupCopy(home, rel) {
  const backupRoot = join(home, ".pera-backups");
  if (!existsSync(backupRoot)) return false;
  return readdirSync(backupRoot).some((name) =>
    existsSync(join(backupRoot, name, ...rel.split("/"))),
  );
}

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

const TEST_KIT = makeTmp("pera-install-kit-");
cloneKit(TEST_KIT);
const INSTALL_SCRIPT = join(TEST_KIT, "scripts", "install.mjs");
after(() => rmSync(TEST_KIT, { recursive: true, force: true }));

test("clean install creates manifest and copies all files; second run writes 0", () => {
  const home = makeTmp();
  try {
    const res1 = runInstall(INSTALL_SCRIPT, ["--home", home]);
    assert.equal(res1.status, 0, res1.stderr || res1.stdout);

    const manifestPath = join(home, ".agents", "pera", ".install-manifest.json");
    assert.ok(existsSync(manifestPath), "manifest must exist");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    assert.equal(manifest.version, 1);
    assert.ok(manifest.files[".agents/skills/pera-orquestrador/SKILL.md"]);
    assert.ok(manifest.files[".agents/pera/GUIA-PERA.md"]);
    assert.equal(
      readFileSync(join(home, ".agents", "pera", "GUIA-PERA.md"), "utf8"),
      readFileSync(join(TEST_KIT, "GUIA-PERA.md"), "utf8"),
    );
    assert.ok(manifest.files[".agents/pera/models.json"]);
    assert.equal(manifest.files[".agents/pera/models.json"].kind, "models");
    assert.ok(manifest.files[".t3/workflows/lib/models.ts"]);
    assert.equal(manifest.files[".t3/workflows/lib/models.ts"].kind, "models");
    assert.equal(manifest.files[".codex/AGENTS.md"], undefined, "policy file must not be in manifest");
    assert.equal(manifest.files[".gemini/config/skills.json"], undefined, "skills.json must not be in manifest");

    const res2 = runInstall(INSTALL_SCRIPT, ["--home", home]);
    assert.equal(res2.status, 0, res2.stderr || res2.stdout);
    assert.match(res2.stdout, /Atualizados\/criados:\s*0/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("retired manifest mappings are checked, backed up, and removed", () => {
  const home = makeTmp();
  try {
    const retired = seedRetiredMappings(home);
    const beforeCheck = snapshotDir(home);

    const check = runInstall(INSTALL_SCRIPT, ["--home", home, "--check"]);
    assert.equal(check.status, 1);
    for (const rel of retired) assert.ok(check.stdout.includes(rel), `${rel} should be reported`);
    assert.equal(snapshotDir(home).hash, beforeCheck.hash, "--check must not change files");

    const migrated = runInstall(INSTALL_SCRIPT, ["--home", home]);
    assert.equal(migrated.status, 0, migrated.stderr || migrated.stdout);
    const manifestPath = join(home, ".agents", "pera", ".install-manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    for (const rel of retired) {
      assert.ok(!existsSync(join(home, ...rel.split("/"))), `${rel} should be removed`);
      assert.ok(hasBackupCopy(home, rel), `${rel} should have a backup`);
      assert.equal(manifest.files[rel], undefined, `${rel} should leave the manifest`);
    }

    const guide = readFileSync(join(TEST_KIT, "GUIA-PERA.md"));
    assert.equal(manifest.files[".agents/pera/GUIA-PERA.md"].sha256, sha256(guide));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("partial installs prune only their retired mapping and keep the shared guide current", () => {
  const t3Home = makeTmp();
  const orcaHome = makeTmp();
  try {
    const retired = seedRetiredMappings(t3Home);
    const onlyT3 = runInstall(INSTALL_SCRIPT, ["--home", t3Home, "--only-t3"]);
    assert.equal(onlyT3.status, 0, onlyT3.stderr || onlyT3.stdout);
    assert.ok(!existsSync(join(t3Home, ...retired[0].split("/"))));
    assert.ok(hasBackupCopy(t3Home, retired[0]));
    assert.ok(existsSync(join(t3Home, ...retired[1].split("/"))));

    const t3ManifestPath = join(t3Home, ".agents", "pera", ".install-manifest.json");
    const t3Manifest = JSON.parse(readFileSync(t3ManifestPath, "utf8"));
    assert.equal(t3Manifest.files[retired[0]], undefined);
    assert.ok(t3Manifest.files[retired[1]], "out-of-scope Orca mapping should remain managed");
    assert.equal(
      t3Manifest.files[".agents/pera/GUIA-PERA.md"].sha256,
      sha256(readFileSync(join(TEST_KIT, "GUIA-PERA.md"))),
    );
    const t3CheckBefore = snapshotDir(t3Home);
    const t3Check = runInstall(INSTALL_SCRIPT, ["--home", t3Home, "--only-t3", "--check"]);
    assert.equal(t3Check.status, 0, t3Check.stdout);
    assert.equal(snapshotDir(t3Home).hash, t3CheckBefore.hash);

    seedRetiredMappings(orcaHome);
    const onlyOrca = runInstall(INSTALL_SCRIPT, ["--home", orcaHome, "--only-orca"]);
    assert.equal(onlyOrca.status, 0, onlyOrca.stderr || onlyOrca.stdout);
    assert.ok(existsSync(join(orcaHome, ...retired[0].split("/"))));
    assert.ok(!existsSync(join(orcaHome, ...retired[1].split("/"))));
    assert.ok(hasBackupCopy(orcaHome, retired[1]));

    const orcaManifestPath = join(orcaHome, ".agents", "pera", ".install-manifest.json");
    const orcaManifest = JSON.parse(readFileSync(orcaManifestPath, "utf8"));
    assert.ok(orcaManifest.files[retired[0]], "out-of-scope T3 mapping should remain managed");
    assert.equal(orcaManifest.files[retired[1]], undefined);
    assert.equal(
      orcaManifest.files[".agents/pera/GUIA-PERA.md"].sha256,
      sha256(readFileSync(join(TEST_KIT, "GUIA-PERA.md"))),
    );
    const orcaCheckBefore = snapshotDir(orcaHome);
    const orcaCheck = runInstall(INSTALL_SCRIPT, ["--home", orcaHome, "--only-orca", "--check"]);
    assert.equal(orcaCheck.status, 0, orcaCheck.stdout);
    assert.equal(snapshotDir(orcaHome).hash, orcaCheckBefore.hash);
  } finally {
    rmSync(t3Home, { recursive: true, force: true });
    rmSync(orcaHome, { recursive: true, force: true });
  }
});

test("legacy T3 guide is detected only for T3 and pruned only on request", () => {
  const keepHome = makeTmp();
  const pruneHome = makeTmp();
  const orcaHome = makeTmp();
  const legacyGuide = ".t3/GUIA-PERA-T3CODE.md";
  const otherT3File = ".t3/custom-workflow.ts";
  try {
    for (const home of [keepHome, pruneHome, orcaHome]) {
      for (const [rel, content] of [
        [legacyGuide, "legacy guide\n"],
        [otherT3File, "custom user workflow\n"],
      ]) {
        const path = join(home, ...rel.split("/"));
        mkdirSync(join(home, ...rel.split("/").slice(0, -1)), { recursive: true });
        writeFileSync(path, content, "utf8");
      }
    }

    const ordinary = runInstall(INSTALL_SCRIPT, ["--home", keepHome, "--only-t3"]);
    assert.equal(ordinary.status, 0, ordinary.stderr || ordinary.stdout);
    assert.ok(ordinary.stdout.includes(legacyGuide));
    assert.ok(existsSync(join(keepHome, ...legacyGuide.split("/"))));
    assert.ok(existsSync(join(keepHome, ...otherT3File.split("/"))));
    assert.ok(!ordinary.stdout.includes("custom-workflow"));

    const onlyOrca = runInstall(INSTALL_SCRIPT, ["--home", orcaHome, "--only-orca", "--dry-run"]);
    assert.equal(onlyOrca.status, 0, onlyOrca.stderr || onlyOrca.stdout);
    assert.ok(!onlyOrca.stdout.includes("GUIA-PERA-T3CODE"));
    assert.ok(existsSync(join(orcaHome, ...legacyGuide.split("/"))));

    const pruned = runInstall(INSTALL_SCRIPT, ["--home", pruneHome, "--only-t3", "--prune-legacy"]);
    assert.equal(pruned.status, 0, pruned.stderr || pruned.stdout);
    assert.ok(!existsSync(join(pruneHome, ...legacyGuide.split("/"))));
    assert.ok(existsSync(join(pruneHome, ...otherT3File.split("/"))));
    assert.ok(hasBackupCopy(pruneHome, legacyGuide));
    assert.ok(!pruned.stdout.includes("custom-workflow"));
  } finally {
    rmSync(keepHome, { recursive: true, force: true });
    rmSync(pruneHome, { recursive: true, force: true });
    rmSync(orcaHome, { recursive: true, force: true });
  }
});

test("removed kit file is pruned with backup and empty parent dir removed", () => {
  const home = makeTmp();
  const kit = makeTmp("pera-kit-clone-");
  try {
    cloneKit(kit);
    const extraFile = join(kit, "skills", "pera-orquestrador", "sub", "extra.md");
    mkdirSync(join(kit, "skills", "pera-orquestrador", "sub"), { recursive: true });
    writeFileSync(extraFile, "# extra\n", "utf8");

    const kitInstaller = join(kit, "scripts", "install.mjs");
    assert.equal(runInstall(kitInstaller, ["--home", home]).status, 0);
    const installedExtra = join(home, ".agents", "skills", "pera-orquestrador", "sub", "extra.md");
    assert.ok(existsSync(installedExtra));

    // Remove from kit and re-run
    rmSync(extraFile);
    const res = runInstall(kitInstaller, ["--home", home]);
    assert.equal(res.status, 0, res.stderr || res.stdout);
    assert.ok(!existsSync(installedExtra), "extra file should be pruned");
    assert.ok(!existsSync(join(home, ".agents", "skills", "pera-orquestrador", "sub")), "empty parent dir should be removed");
    assert.match(res.stdout, /Removidos \(lixo\):\s*1/);
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(kit, { recursive: true, force: true });
  }
});

test("user file not in manifest survives; legacy orphan reported and deleted only with --prune-legacy", () => {
  const home = makeTmp();
  try {
    // Legacy state (no manifest)
    const peraDir = join(home, ".agents", "pera");
    mkdirSync(peraDir, { recursive: true });
    const orphanPath = join(peraDir, "old-unused.txt");
    writeFileSync(orphanPath, "legacy orphan\n", "utf8");

    // Dry/normal install without --prune-legacy reports orphan but keeps it
    const res1 = runInstall(INSTALL_SCRIPT, ["--home", home, "--dry-run"]);
    assert.equal(res1.status, 0);
    assert.match(res1.stdout, /old-unused\.txt/);
    assert.ok(existsSync(orphanPath));

    // With --prune-legacy (still no manifest), orphan is deleted with backup
    const res2 = runInstall(INSTALL_SCRIPT, ["--home", home, "--prune-legacy"]);
    assert.equal(res2.status, 0);
    assert.ok(!existsSync(orphanPath), "legacy orphan should be removed with --prune-legacy");
    assert.match(res2.stdout, /Removidos \(lixo\):\s*1/);

    // Now manifest exists; a new user file inside ~/.agents/pera/ must survive
    const userNote = join(peraDir, "my-notes.md");
    writeFileSync(userNote, "personal\n", "utf8");
    const res3 = runInstall(INSTALL_SCRIPT, ["--home", home]);
    assert.equal(res3.status, 0);
    assert.ok(existsSync(userNote), "user file not in manifest must survive");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("models.json merges user active and kit additions; invalid JSON is untouched and flagged", () => {
  const home = makeTmp();
  const kit = makeTmp("pera-kit-models-");
  try {
    cloneKit(kit);
    const kitInstaller = join(kit, "scripts", "install.mjs");
    assert.equal(runInstall(kitInstaller, ["--home", home]).status, 0);

    const userModelsPath = join(home, ".agents", "pera", "models.json");
    const userModels = JSON.parse(readFileSync(userModelsPath, "utf8"));
    userModels.profiles.implementerSimple.active = {
      agent: "claude",
      model: "claude-haiku-custom",
      effort: "low",
    };
    userModels.profiles.implementerSimple.alternatives.mycustom = {
      agent: "claude",
      model: "claude-custom",
      effort: "low",
    };
    writeFileSync(userModelsPath, `${JSON.stringify(userModels, null, 2)}\n`, "utf8");

    // Kit adds a new profile and a new alternative
    const kitModelsPath = join(kit, "orca", "models.json");
    const kitModels = JSON.parse(readFileSync(kitModelsPath, "utf8"));
    kitModels.profiles.newKitProfile = {
      role: "New role",
      active: { agent: "codex", model: "gpt-new", effort: "low" },
      alternatives: { codex: { agent: "codex", model: "gpt-new", effort: "low" } },
    };
    kitModels.profiles.implementerSimple.alternatives.newkit = {
      agent: "codex",
      model: "gpt-alt",
      effort: "low",
    };
    writeFileSync(kitModelsPath, `${JSON.stringify(kitModels, null, 2)}\n`, "utf8");

    const res = runInstall(kitInstaller, ["--home", home]);
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const merged = JSON.parse(readFileSync(userModelsPath, "utf8"));
    assert.equal(merged.profiles.implementerSimple.active.model, "claude-haiku-custom");
    assert.ok(merged.profiles.implementerSimple.alternatives.mycustom);
    assert.ok(merged.profiles.implementerSimple.alternatives.newkit);
    assert.ok(merged.profiles.newKitProfile);

    // Invalid user JSON
    writeFileSync(userModelsPath, "{ invalid json", "utf8");
    const resInvalid = runInstall(kitInstaller, ["--home", home]);
    assert.equal(resInvalid.status, 0);
    assert.equal(readFileSync(userModelsPath, "utf8"), "{ invalid json");
    assert.match(resInvalid.stdout, /Conflitos\/atenção:\s*1/);
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(kit, { recursive: true, force: true });
  }
});

test("models.ts updates when untouched, preserves and saves kit-new when edited", () => {
  const home = makeTmp();
  const kit = makeTmp("pera-kit-modelsts-");
  try {
    cloneKit(kit);
    const kitInstaller = join(kit, "scripts", "install.mjs");
    const kitModelsTs = join(kit, "t3", "workflows", "lib", "models.ts");
    const userModelsTs = join(home, ".t3", "workflows", "lib", "models.ts");

    assert.equal(runInstall(kitInstaller, ["--home", home]).status, 0);

    // Update kit models.ts while user never edited it
    writeFileSync(kitModelsTs, `${readFileSync(kitModelsTs, "utf8")}\n// kit v2\n`, "utf8");
    const res1 = runInstall(kitInstaller, ["--home", home]);
    assert.equal(res1.status, 0);
    assert.match(readFileSync(userModelsTs, "utf8"), /\/\/ kit v2/);

    // Now user edits models.ts, then kit updates to v3
    writeFileSync(userModelsTs, `${readFileSync(userModelsTs, "utf8")}\n// user edit\n`, "utf8");
    writeFileSync(kitModelsTs, `${readFileSync(kitModelsTs, "utf8")}\n// kit v3\n`, "utf8");
    const res2 = runInstall(kitInstaller, ["--home", home]);
    assert.equal(res2.status, 0);
    assert.match(readFileSync(userModelsTs, "utf8"), /\/\/ user edit/);
    assert.match(res2.stderr, /kit-new/);
    assert.match(res2.stdout, /Conflitos\/atenção:\s*1/);
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(kit, { recursive: true, force: true });
  }
});

test("--dry-run and --check write nothing; --check exit codes match state", () => {
  const home = makeTmp();
  try {
    // Missing -> --check exits 1 and writes nothing
    const beforeEmpty = snapshotDir(home);
    const chk1 = runInstall(INSTALL_SCRIPT, ["--home", home, "--check"]);
    assert.equal(chk1.status, 1);
    assert.equal(snapshotDir(home).hash, beforeEmpty.hash);

    // --dry-run writes nothing
    const dry = runInstall(INSTALL_SCRIPT, ["--home", home, "--dry-run"]);
    assert.equal(dry.status, 0);
    assert.equal(snapshotDir(home).hash, beforeEmpty.hash);

    // Install, then --check exits 0 and writes nothing
    assert.equal(runInstall(INSTALL_SCRIPT, ["--home", home]).status, 0);
    const beforeOk = snapshotDir(home);
    const chk2 = runInstall(INSTALL_SCRIPT, ["--home", home, "--check"]);
    assert.equal(chk2.status, 0, chk2.stdout);
    assert.equal(snapshotDir(home).hash, beforeOk.hash);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("backups rotation keeps only newest N timestamped directories", () => {
  const home = makeTmp();
  try {
    const backupsDir = join(home, ".pera-backups");
    mkdirSync(backupsDir, { recursive: true });
    for (const ts of ["20250101-000001", "20250101-000002", "20250101-000003", "20250101-000004"]) {
      mkdirSync(join(backupsDir, ts), { recursive: true });
    }
    mkdirSync(join(backupsDir, "keep-me-manual"), { recursive: true });

    const res = runInstall(INSTALL_SCRIPT, ["--home", home, "--keep-backups", "2"]);
    assert.equal(res.status, 0);
    const remaining = readdirSync(backupsDir).sort();
    assert.deepEqual(remaining, ["20250101-000003", "20250101-000004", "keep-me-manual"]);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("policy block with broken markers is not modified and reports conflict", () => {
  const home = makeTmp();
  try {
    const agentsMd = join(home, ".codex", "AGENTS.md");
    mkdirSync(join(home, ".codex"), { recursive: true });
    const broken = "# My Rules\n<!-- PERA-POLICY:START -->\nunclosed block\n";
    writeFileSync(agentsMd, broken, "utf8");

    const res = runInstall(INSTALL_SCRIPT, ["--home", home]);
    assert.equal(res.status, 0);
    assert.equal(readFileSync(agentsMd, "utf8"), broken);
    assert.match(res.stdout, /Conflitos\/atenção:\s*1/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("policy block with duplicated START or END markers is not modified and reports conflict", () => {
  const home = makeTmp();
  try {
    const agentsMd = join(home, ".codex", "AGENTS.md");
    mkdirSync(join(home, ".codex"), { recursive: true });
    const duplicated = [
      "# My Rules",
      "<!-- PERA-POLICY:START -->",
      "block 1",
      "<!-- PERA-POLICY:END -->",
      "KEEP MY USER TEXT",
      "<!-- PERA-POLICY:START -->",
      "block 2",
      "<!-- PERA-POLICY:END -->",
      "",
    ].join("\n");
    writeFileSync(agentsMd, duplicated, "utf8");

    const chk = runInstall(INSTALL_SCRIPT, ["--home", home, "--check"]);
    assert.equal(chk.status, 1);
    assert.match(chk.stdout, /duplicados/i);

    const res = runInstall(INSTALL_SCRIPT, ["--home", home]);
    assert.equal(res.status, 0);
    assert.equal(readFileSync(agentsMd, "utf8"), duplicated);
    assert.match(res.stdout, /Conflitos\/atenção:\s*1/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("manifest prune rejects path traversal and invalid keys without deleting outside files", () => {
  const home = makeTmp();
  try {
    const victimPath = join(home, "victim.txt");
    writeFileSync(victimPath, "do not delete\n", "utf8");

    // First install creates a valid manifest
    assert.equal(runInstall(INSTALL_SCRIPT, ["--home", home]).status, 0);

    // Inject malicious traversal key into manifest
    const manifestPath = join(home, ".agents", "pera", ".install-manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    manifest.files[".agents/pera/../../victim.txt"] = { sha256: "abc", kind: "managed" };
    manifest.files[".agents/pera/../other.txt"] = { sha256: "def", kind: "managed" };
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

    const chk = runInstall(INSTALL_SCRIPT, ["--home", home, "--check"]);
    assert.equal(chk.status, 1);
    assert.match(chk.stdout, /Chave inválida/i);

    const res = runInstall(INSTALL_SCRIPT, ["--home", home]);
    assert.equal(res.status, 0);
    assert.ok(existsSync(victimPath), "victim file outside managed roots must not be deleted");
    assert.match(res.stdout, /Conflitos\/atenção:\s*2/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
