#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

const POLICY_START = "<!-- PERA-POLICY:START -->";
const POLICY_END = "<!-- PERA-POLICY:END -->";
const MANIFEST_REL = ".agents/pera/.install-manifest.json";
const SHARED_GUIDE_REL = ".agents/pera/GUIA-PERA.md";
const MODELS_JSON_REL = ".agents/pera/models.json";
const MODELS_TS_REL = ".t3/workflows/lib/models.ts";
const BACKUP_TS_RE = /^\d{8}-\d{6}$/;

function parseArgs(argv) {
  const opts = {
    onlyT3: false,
    onlyOrca: false,
    forceModels: false,
    noPolicy: false,
    dryRun: false,
    check: false,
    pruneLegacy: false,
    keepBackups: 10,
    home: homedir(),
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--only-t3") opts.onlyT3 = true;
    else if (arg === "--only-orca") opts.onlyOrca = true;
    else if (arg === "--force-models") opts.forceModels = true;
    else if (arg === "--no-policy") opts.noPolicy = true;
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--check") opts.check = true;
    else if (arg === "--prune-legacy") opts.pruneLegacy = true;
    else if (arg === "--help" || arg === "-h") opts.help = true;
    else if (arg === "--keep-backups" && argv[i + 1] !== undefined) {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 0) {
        console.error(`Valor inválido para --keep-backups: ${argv[i]} (use inteiro >= 0).`);
        process.exit(1);
      }
      opts.keepBackups = n;
    } else if (arg === "--home" && argv[i + 1]) {
      opts.home = resolve(argv[++i]);
    } else {
      console.error(`Opção desconhecida: ${arg}`);
      process.exit(1);
    }
  }

  if (opts.onlyT3 && opts.onlyOrca) {
    console.error("Use apenas uma entre --only-t3 e --only-orca.");
    process.exit(1);
  }

  return opts;
}

function printHelp() {
  console.log(`Uso: node scripts/install.mjs [opções]

Instala ou atualiza a política PERA (T3 Code + Skills + Orca) na pasta do usuário.

Opções:
  --only-t3           Instala apenas T3 Code + Skills + Política Global (pula Orca)
  --only-orca         Instala apenas Orca + Skills + Política Global (pula T3 Code)
  --force-models      Sobrescreve models.ts / models.json mesmo se já existirem
  --no-policy         Não altera AGENTS.md / GEMINI.md / CLAUDE.md
  --dry-run           Mostra o que seria feito sem escrever arquivos
  --check             Somente leitura: verifica pendências (exit 0 ok, exit 1 desatualizado)
  --prune-legacy      Remove órfãos legados (quando ainda não há manifest) com backup
  --keep-backups <N>  Mantém apenas os N backups mais recentes em ~/.pera-backups (padrão 10; 0 = manter todos)
  --home <dir>        Define um diretório home alternativo (útil para testes)
  -h, --help          Exibe esta ajuda
`);
}

function timestampSlug() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

function toPosixRel(homeDir, absPath) {
  return relative(homeDir, absPath).split(sep).join("/");
}

function fromPosixRel(homeDir, relPosix) {
  return join(homeDir, ...relPosix.split("/"));
}

function sha256Buffer(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function sha256File(filePath) {
  return sha256Buffer(readFileSync(filePath));
}

function normalizeEol(text) {
  return text.replace(/\r\n/g, "\n");
}

function getKitCommit(repoRoot) {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

function walkFilesRecursive(dirPath, baseDir = dirPath) {
  if (!existsSync(dirPath)) return [];
  const results = [];
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    const full = join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFilesRecursive(full, baseDir));
    } else if (entry.isFile()) {
      results.push(relative(baseDir, full).split(sep).join("/"));
    }
  }
  return results.sort();
}

function isReadOnly(opts) {
  return opts.dryRun || opts.check;
}

function writeFileAtomic(dest, data, options = {}) {
  const { mode } = options;
  mkdirSync(dirname(dest), { recursive: true });
  const tmpName = `.tmp-${process.pid}-${randomBytes(6).toString("hex")}`;
  const tmpPath = join(dirname(dest), tmpName);
  try {
    writeFileSync(tmpPath, data);
    if (mode !== undefined && process.platform !== "win32") {
      chmodSync(tmpPath, mode);
    }
    renameSync(tmpPath, dest);
  } catch (err) {
    try {
      if (existsSync(tmpPath)) unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

function ensureBackupRoot(ctx) {
  if (isReadOnly(ctx.opts)) return ctx.backupRoot;
  if (!ctx.backupDirCreated) {
    mkdirSync(ctx.backupRoot, { recursive: true });
    ctx.backupDirCreated = true;
  }
  return ctx.backupRoot;
}

function createBackup(targetPath, ctx) {
  if (!existsSync(targetPath)) return;
  ctx.backedUp.push(targetPath);
  if (isReadOnly(ctx.opts)) return;
  const rel = toPosixRel(ctx.opts.home, targetPath);
  const dest = fromPosixRel(ensureBackupRoot(ctx), rel);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(targetPath, dest);
}

function saveKitNew(relPosix, buf, ctx) {
  const dest = fromPosixRel(ctx.backupRoot, `kit-new/${relPosix}`);
  if (!isReadOnly(ctx.opts)) {
    ensureBackupRoot(ctx);
    writeFileAtomic(dest, buf);
  }
  return dest;
}

function loadManifest(manifestPath) {
  if (!existsSync(manifestPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(manifestPath, "utf8"));
    if (parsed && typeof parsed === "object" && parsed.files && typeof parsed.files === "object") {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function isRelInScope(relPosix, installT3, installOrca) {
  if (relPosix === SHARED_GUIDE_REL) return true;
  if (relPosix.startsWith(".agents/skills/")) return true;
  if (relPosix.startsWith(".t3/")) return installT3;
  if (relPosix.startsWith(".agents/pera/")) return installOrca;
  return false;
}

function isSafeManifestKey(key) {
  if (typeof key !== "string" || key.length === 0) return false;
  if (key.includes("\\") || key.includes("\0")) return false;
  if (key.startsWith("/") || /^[A-Za-z]:/.test(key)) return false;
  const parts = key.split("/");
  for (const part of parts) {
    if (part === "" || part === "." || part === "..") return false;
  }
  return true;
}

function isStrictlyInsideRoot(absPath, roots) {
  const resolvedTarget = resolve(absPath);
  return roots.some((root) => {
    const resolvedRoot = resolve(root);
    const rel = relative(resolvedRoot, resolvedTarget);
    return rel !== "" && !rel.startsWith("..") && !rel.startsWith(sep) && !/^[A-Za-z]:/.test(rel);
  });
}

function isRealPathStrictlyInsideRoot(absPath, roots, homeDir) {
  let realHome;
  let realTarget;
  try {
    realHome = realpathSync(homeDir);
    realTarget = realpathSync(absPath);
  } catch {
    return false;
  }
  const resolvedHome = resolve(homeDir);
  return roots.some((root) => {
    const resolvedRoot = resolve(root);
    const relRoot = relative(resolvedHome, resolvedRoot);
    if (
      relRoot === "" ||
      relRoot.startsWith("..") ||
      relRoot.startsWith(sep) ||
      /^[A-Za-z]:/.test(relRoot)
    ) {
      return false;
    }
    const expectedRealRoot = resolve(realHome, relRoot);
    let actualRealRoot;
    try {
      actualRealRoot = realpathSync(root);
    } catch {
      return false;
    }
    if (actualRealRoot !== expectedRealRoot) {
      return false;
    }
    const rel = relative(expectedRealRoot, realTarget);
    return rel !== "" && !rel.startsWith("..") && !rel.startsWith(sep) && !/^[A-Za-z]:/.test(rel);
  });
}

function removeEmptyParentDirs(filePath, stopDirs, homeDir) {
  const stops = new Set(stopDirs.map((d) => resolve(d)));
  let dir = dirname(resolve(filePath));
  while (!stops.has(dir) && isStrictlyInsideRoot(dir, stopDirs)) {
    if (!existsSync(dir)) {
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
      continue;
    }
    if (!isRealPathStrictlyInsideRoot(dir, stopDirs, homeDir)) break;
    try {
      if (lstatSync(dir).isSymbolicLink()) break;
    } catch {
      break;
    }
    const entries = readdirSync(dir);
    if (entries.length > 0) break;
    rmSync(dir, { recursive: true, force: true });
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
}

function rotateBackups(homeDir, keepBackups, dryRun) {
  if (keepBackups === 0 || dryRun) return;
  const backupsDir = join(homeDir, ".pera-backups");
  if (!existsSync(backupsDir)) return;

  const entries = readdirSync(backupsDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && BACKUP_TS_RE.test(e.name))
    .map((e) => e.name)
    .sort()
    .reverse();

  if (entries.length <= keepBackups) return;
  for (const old of entries.slice(keepBackups)) {
    rmSync(join(backupsDir, old), { recursive: true, force: true });
  }
}

function installManagedFile(src, relDest, ctx, options = {}) {
  const { executable = false } = options;
  if (!existsSync(src)) {
    throw new Error(`Arquivo de origem ausente no kit: ${src}`);
  }
  const dest = fromPosixRel(ctx.opts.home, relDest);
  const srcBuf = readFileSync(src);
  const kitSha = sha256Buffer(srcBuf);
  ctx.newManifestFiles[relDest] = { sha256: kitSha, kind: "managed" };
  ctx.producedRels.add(relDest);

  const existed = existsSync(dest);
  if (existed && sha256Buffer(readFileSync(dest)) === kitSha) {
    ctx.unchanged.push(dest);
    return;
  }

  if (existed) {
    ctx.checkIssues.outdated.push(relDest);
    createBackup(dest, ctx);
  } else {
    ctx.checkIssues.missing.push(relDest);
  }

  if (!isReadOnly(ctx.opts)) {
    writeFileAtomic(dest, srcBuf, executable ? { mode: 0o755 } : {});
  }
  ctx.written.push(dest);
}

function isValidActive(active) {
  return (
    active !== null &&
    typeof active === "object" &&
    !Array.isArray(active) &&
    typeof active.agent === "string" &&
    active.agent.trim().length > 0 &&
    typeof active.model === "string" &&
    active.model.trim().length > 0
  );
}

function mergeModelsJson(src, relDest, ctx) {
  const dest = fromPosixRel(ctx.opts.home, relDest);
  const kitBuf = readFileSync(src);
  const kitSha = sha256Buffer(kitBuf);
  const kitJson = JSON.parse(kitBuf.toString("utf8"));
  ctx.producedRels.add(relDest);

  const existed = existsSync(dest);
  if (!existed || ctx.opts.forceModels) {
    ctx.newManifestFiles[relDest] = { sha256: kitSha, kind: "models" };
    if (existed && sha256Buffer(readFileSync(dest)) === kitSha) {
      ctx.unchanged.push(dest);
      return;
    }
    if (existed) {
      ctx.checkIssues.outdated.push(relDest);
      createBackup(dest, ctx);
    } else {
      ctx.checkIssues.missing.push(relDest);
    }
    if (!isReadOnly(ctx.opts)) {
      writeFileAtomic(dest, kitBuf);
    }
    ctx.written.push(dest);
    return;
  }

  let userJson;
  try {
    userJson = JSON.parse(readFileSync(dest, "utf8"));
    if (!userJson || typeof userJson !== "object" || Array.isArray(userJson)) {
      throw new Error("root is not object");
    }
  } catch {
    const msg = `JSON inválido em ${dest}; arquivo não alterado.`;
    console.warn(`[CONFLITO] ${msg}`);
    ctx.conflicts.push(msg);
    ctx.checkIssues.conflicts.push(msg);
    ctx.preserved.push(dest);
    const prev = ctx.prevManifest?.files?.[relDest];
    ctx.newManifestFiles[relDest] = {
      sha256: prev ? prev.sha256 : null,
      kind: "models",
    };
    return;
  }

  const kitProfiles = kitJson.profiles && typeof kitJson.profiles === "object" ? kitJson.profiles : {};
  const userProfiles = userJson.profiles && typeof userJson.profiles === "object" ? userJson.profiles : {};

  const mergedProfiles = {};
  const addedProfiles = [];
  const removedProfiles = [];
  const addedAlts = [];
  const removedAlts = [];

  for (const name of Object.keys(userProfiles)) {
    if (!(name in kitProfiles)) {
      removedProfiles.push(name);
    }
  }

  for (const [name, kitProfile] of Object.entries(kitProfiles)) {
    const userProfile = userProfiles[name];
    if (!userProfile || typeof userProfile !== "object") {
      addedProfiles.push(name);
    }

    const kitAlts =
      kitProfile.alternatives && typeof kitProfile.alternatives === "object"
        ? kitProfile.alternatives
        : {};
    const userAlts =
      userProfile && userProfile.alternatives && typeof userProfile.alternatives === "object"
        ? userProfile.alternatives
        : {};

    const mergedAlts = { ...kitAlts };
    for (const altName of Object.keys(kitAlts)) {
      if (userProfile && !(altName in userAlts)) {
        addedAlts.push(`${name}.${altName}`);
      }
    }
    for (const [altName, altVal] of Object.entries(userAlts)) {
      if (!(altName in kitAlts)) {
        mergedAlts[altName] = altVal;
      }
    }

    const active =
      userProfile && isValidActive(userProfile.active) ? userProfile.active : kitProfile.active;

    mergedProfiles[name] = {
      ...kitProfile,
      active,
      alternatives: mergedAlts,
    };
  }

  const result = {};
  for (const [k, v] of Object.entries(kitJson)) {
    if (k === "profiles") {
      result.profiles = mergedProfiles;
    } else {
      result[k] = v;
    }
  }

  const nextStr = `${JSON.stringify(result, null, 2)}\n`;
  const canonical = (val) => {
    if (Array.isArray(val)) return val.map(canonical);
    if (val && typeof val === "object") {
      const out = {};
      for (const k of Object.keys(val).sort()) out[k] = canonical(val[k]);
      return out;
    }
    return val;
  };
  const semanticallyEqual =
    JSON.stringify(canonical(userJson)) === JSON.stringify(canonical(result));
  ctx.newManifestFiles[relDest] = { sha256: kitSha, kind: "models" };

  if (addedProfiles.length > 0 || removedProfiles.length > 0 || addedAlts.length > 0 || removedAlts.length > 0) {
    ctx.modelsJsonChanges = { addedProfiles, removedProfiles, addedAlts, removedAlts };
  }

  if (semanticallyEqual) {
    ctx.unchanged.push(dest);
    return;
  }

  ctx.checkIssues.modelsJsonDiff.push({
    addedProfiles,
    removedProfiles,
    addedAlts,
    removedAlts,
  });

  createBackup(dest, ctx);
  if (!isReadOnly(ctx.opts)) {
    writeFileAtomic(dest, nextStr);
  }
  ctx.written.push(dest);
}

function mergeModelsTs(src, relDest, ctx) {
  const dest = fromPosixRel(ctx.opts.home, relDest);
  const kitBuf = readFileSync(src);
  const kitSha = sha256Buffer(kitBuf);
  ctx.producedRels.add(relDest);

  const existed = existsSync(dest);
  if (!existed || ctx.opts.forceModels) {
    ctx.newManifestFiles[relDest] = { sha256: kitSha, kind: "models" };
    if (existed && sha256Buffer(readFileSync(dest)) === kitSha) {
      ctx.unchanged.push(dest);
      return;
    }
    if (existed) {
      ctx.checkIssues.outdated.push(relDest);
      createBackup(dest, ctx);
    } else {
      ctx.checkIssues.missing.push(relDest);
    }
    if (!isReadOnly(ctx.opts)) {
      writeFileAtomic(dest, kitBuf);
    }
    ctx.written.push(dest);
    return;
  }

  const destSha = sha256File(dest);
  if (destSha === kitSha) {
    ctx.newManifestFiles[relDest] = { sha256: kitSha, kind: "models" };
    ctx.unchanged.push(dest);
    return;
  }

  const prevEntry = ctx.prevManifest?.files?.[relDest];
  const prevSha = prevEntry ? prevEntry.sha256 : null;

  if (prevSha && destSha === prevSha) {
    // Usuário nunca editou; atualiza para a versão do kit
    ctx.checkIssues.outdated.push(relDest);
    createBackup(dest, ctx);
    if (!isReadOnly(ctx.opts)) {
      writeFileAtomic(dest, kitBuf);
    }
    ctx.written.push(dest);
    ctx.newManifestFiles[relDest] = { sha256: kitSha, kind: "models" };
    return;
  }

  // Usuário editou ou instalação legada sem manifest
  ctx.preserved.push(dest);
  ctx.newManifestFiles[relDest] = { sha256: prevSha, kind: "models" };

  if (prevSha !== kitSha) {
    const kitNewPath = saveKitNew(relDest, kitBuf, ctx);
    const msg = `models.ts modificado localmente (ou legado sem manifest). Seu arquivo foi mantido em ${dest}; nova versão do kit salva em ${kitNewPath}.`;
    if (!ctx.opts.check) {
      console.warn(`[CONFLITO] ${msg}`);
    }
    ctx.conflicts.push(msg);
    ctx.checkIssues.userModifiedModels.push(relDest);
  }
}

function mergePolicyBlock(targetPath, policyBody, ctx) {
  const wrapped = `${POLICY_START}\n${policyBody.trim()}\n${POLICY_END}\n`;
  const existed = existsSync(targetPath);
  const rawCurrent = existed ? readFileSync(targetPath, "utf8") : "";
  const current = normalizeEol(rawCurrent);

  const startMatches = current.split(POLICY_START).length - 1;
  const endMatches = current.split(POLICY_END).length - 1;
  const startIdx = current.indexOf(POLICY_START);
  const endIdx = current.indexOf(POLICY_END);

  if (
    startMatches > 1 ||
    endMatches > 1 ||
    (startMatches === 1 && endMatches === 0) ||
    (startMatches === 0 && endMatches === 1) ||
    (startMatches === 1 && endMatches === 1 && endIdx < startIdx)
  ) {
    const msg = `Marcadores PERA-POLICY quebrados ou duplicados em ${targetPath}; arquivo não alterado.`;
    if (!ctx.opts.check) {
      console.warn(`[CONFLITO] ${msg}`);
    }
    ctx.conflicts.push(msg);
    ctx.checkIssues.policyIssues.push(msg);
    ctx.preserved.push(targetPath);
    return;
  }

  let next;
  if (startMatches === 1 && endMatches === 1 && endIdx > startIdx) {
    const before = current.slice(0, startIdx).trimEnd();
    const after = current.slice(endIdx + POLICY_END.length).trimStart();
    next = [before, wrapped.trimEnd(), after.trimEnd()].filter(Boolean).join("\n\n") + "\n";
  } else if (current.trim().length > 0) {
    next = `${current.trimEnd()}\n\n${wrapped}`;
  } else {
    next = wrapped;
  }

  if (existed && current === next) {
    ctx.unchanged.push(targetPath);
    return;
  }

  const rel = toPosixRel(ctx.opts.home, targetPath);
  if (existed) {
    ctx.checkIssues.policyIssues.push(`Bloco desatualizado em ${rel}`);
    createBackup(targetPath, ctx);
  } else {
    ctx.checkIssues.policyIssues.push(`Arquivo ausente: ${rel}`);
  }

  if (!isReadOnly(ctx.opts)) {
    writeFileAtomic(targetPath, next);
  }
  ctx.written.push(targetPath);
}

function mergeGeminiSkillsJson(targetPath, ctx) {
  const desiredPath = "~/.agents/skills";
  const existed = existsSync(targetPath);
  let data = { entries: [] };

  if (existed) {
    try {
      const parsed = JSON.parse(readFileSync(targetPath, "utf8"));
      if (parsed && typeof parsed === "object") {
        data = parsed;
      }
    } catch {
      const msg = `Não foi possível interpretar JSON existente em ${targetPath}; pulando merge automático.`;
      if (!ctx.opts.check) {
        console.warn(`[AVISO] ${msg}`);
      }
      ctx.conflicts.push(msg);
      ctx.checkIssues.conflicts.push(msg);
      return;
    }
  }

  if (!Array.isArray(data.entries)) {
    data.entries = [];
  }

  const alreadyRegistered = data.entries.some(
    (entry) =>
      entry &&
      typeof entry === "object" &&
      typeof entry.path === "string" &&
      entry.path.replace(/\\/g, "/").replace(/\/+$/, "") === desiredPath,
  );

  if (alreadyRegistered) {
    ctx.unchanged.push(targetPath);
    return;
  }

  data.entries.push({ path: desiredPath });
  const nextJson = `${JSON.stringify(data, null, 2)}\n`;
  const rel = toPosixRel(ctx.opts.home, targetPath);

  if (existed) {
    ctx.checkIssues.outdated.push(rel);
    createBackup(targetPath, ctx);
  } else {
    ctx.checkIssues.missing.push(rel);
  }

  if (!isReadOnly(ctx.opts)) {
    writeFileAtomic(targetPath, nextJson);
  }
  ctx.written.push(targetPath);
}

function findLegacyOrphans(ctx, installOrca) {
  const orphans = [];
  const skillsDir = join(ctx.opts.home, ".agents", "skills");
  if (existsSync(skillsDir)) {
    for (const entry of readdirSync(skillsDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.startsWith("pera-")) continue;
      const dir = join(skillsDir, entry.name);
      for (const rel of walkFilesRecursive(dir)) {
        const homeRel = `.agents/skills/${entry.name}/${rel}`;
        if (!ctx.producedRels.has(homeRel)) {
          orphans.push(homeRel);
        }
      }
    }
  }

  if (!ctx.opts.onlyOrca) {
    const legacyT3Guide = ".t3/GUIA-PERA-T3CODE.md";
    if (
      existsSync(fromPosixRel(ctx.opts.home, legacyT3Guide)) &&
      !ctx.producedRels.has(legacyT3Guide)
    ) {
      orphans.push(legacyT3Guide);
    }
  }

  if (installOrca) {
    const peraDir = join(ctx.opts.home, ".agents", "pera");
    if (existsSync(peraDir)) {
      for (const rel of walkFilesRecursive(peraDir)) {
        const homeRel = `.agents/pera/${rel}`;
        if (homeRel === MANIFEST_REL || homeRel === MODELS_JSON_REL) continue;
        if (!ctx.producedRels.has(homeRel)) {
          orphans.push(homeRel);
        }
      }
    }
  }

  return orphans.sort();
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  const repoRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
  const installT3 = !opts.onlyOrca;
  const installOrca = !opts.onlyT3;
  const manifestPath = fromPosixRel(opts.home, MANIFEST_REL);
  const prevManifest = loadManifest(manifestPath);

  const ctx = {
    opts,
    repoRoot,
    backupRoot: join(opts.home, ".pera-backups", timestampSlug()),
    backupDirCreated: false,
    prevManifest,
    newManifestFiles: {},
    producedRels: new Set(),
    written: [],
    unchanged: [],
    preserved: [],
    backedUp: [],
    removed: [],
    conflicts: [],
    legacyOrphans: [],
    modelsJsonChanges: null,
    checkIssues: {
      missing: [],
      outdated: [],
      userModifiedModels: [],
      modelsJsonDiff: [],
      wouldPrune: [],
      legacyOrphans: [],
      policyIssues: [],
      conflicts: [],
    },
  };

  const stopDirs = [
    join(opts.home, ".agents", "skills"),
    join(opts.home, ".agents", "pera"),
    join(opts.home, ".t3", "workflows"),
    join(opts.home, ".t3"),
  ];

  const modeLabel = opts.check ? " (CHECK)" : opts.dryRun ? " (DRY-RUN)" : "";
  console.log(`==> Instalando PERA Kit em ${opts.home}${modeLabel}`);

  // 1. Guia PERA compartilhado entre T3 Code e Orca
  installManagedFile(join(repoRoot, "GUIA-PERA.md"), SHARED_GUIDE_REL, ctx);

  // 2. Skills compartilhadas (diretório inteiro recursivo)
  const skillsSrcDir = join(repoRoot, "skills");
  for (const skillEntry of readdirSync(skillsSrcDir, { withFileTypes: true })) {
    if (!skillEntry.isDirectory()) continue;
    const skillName = skillEntry.name;
    const skillDir = join(skillsSrcDir, skillName);
    if (!existsSync(join(skillDir, "SKILL.md"))) continue;
    for (const rel of walkFilesRecursive(skillDir)) {
      const srcFile = join(skillDir, ...rel.split("/"));
      const relDest = `.agents/skills/${skillName}/${rel}`;
      installManagedFile(srcFile, relDest, ctx);
    }
  }

  // 3. T3 Code workflows + registro de skills do Gemini/Antigravity
  if (installT3) {
    const t3Managed = [
      ["t3/workflows/nivel-2.ts", ".t3/workflows/nivel-2.ts"],
      ["t3/workflows/nivel-3-fase-3-tdd.ts", ".t3/workflows/nivel-3-fase-3-tdd.ts"],
      ["t3/workflows/nivel-3-fase-3-sem-tdd.ts", ".t3/workflows/nivel-3-fase-3-sem-tdd.ts"],
      ["t3/workflows/lib/prompts.ts", ".t3/workflows/lib/prompts.ts"],
    ];

    for (const [relSrc, relDest] of t3Managed) {
      installManagedFile(join(repoRoot, relSrc), relDest, ctx);
    }

    mergeModelsTs(join(repoRoot, "t3/workflows/lib/models.ts"), MODELS_TS_REL, ctx);

    mergeGeminiSkillsJson(join(opts.home, ".gemini", "config", "skills.json"), ctx);
  }

  // 4. Orca (scripts + BOT-SOUL + models.json)
  if (installOrca) {
    const orcaManaged = [
      ["orca/BOT-SOUL.md", ".agents/pera/BOT-SOUL.md", false],
      ["orca/bin/pera-model.mjs", ".agents/pera/bin/pera-model.mjs", true],
      ["orca/bin/pera-git-guard.mjs", ".agents/pera/bin/pera-git-guard.mjs", true],
      ["orca/bin/pera-server.mjs", ".agents/pera/bin/pera-server.mjs", true],
      ["orca/bin/pera-auth-fetch.mjs", ".agents/pera/bin/pera-auth-fetch.mjs", true],
    ];

    for (const [relSrc, relDest, executable] of orcaManaged) {
      installManagedFile(join(repoRoot, relSrc), relDest, ctx, { executable });
    }

    mergeModelsJson(join(repoRoot, "orca/models.json"), MODELS_JSON_REL, ctx);
  }

  // 4. Prune baseado no manifest anterior (ou órfãos legados se não houver manifest)
  const managedRoots = [
    join(opts.home, ".agents", "skills"),
    join(opts.home, ".agents", "pera"),
    join(opts.home, ".t3"),
  ];
  if (prevManifest) {
    for (const [relKey, entry] of Object.entries(prevManifest.files)) {
      if (!isSafeManifestKey(relKey)) {
        const msg = `Chave inválida ignorada no manifest: ${relKey}`;
        if (!opts.check) {
          console.warn(`[CONFLITO] ${msg}`);
        }
        ctx.conflicts.push(msg);
        ctx.checkIssues.conflicts.push(msg);
        continue;
      }
      if (!isRelInScope(relKey, installT3, installOrca)) {
        // Preserva entradas fora do escopo (--only-t3 / --only-orca)
        ctx.newManifestFiles[relKey] = entry;
        continue;
      }
      if (!ctx.producedRels.has(relKey)) {
        const absPath = fromPosixRel(opts.home, relKey);
        if (!isStrictlyInsideRoot(absPath, managedRoots)) {
          const msg = `Caminho fora dos diretórios gerenciados ignorado no prune: ${relKey}`;
          if (!opts.check) {
            console.warn(`[CONFLITO] ${msg}`);
          }
          ctx.conflicts.push(msg);
          ctx.checkIssues.conflicts.push(msg);
          continue;
        }
        if (existsSync(absPath)) {
          if (!isRealPathStrictlyInsideRoot(absPath, managedRoots, opts.home)) {
            const msg = `Caminho real fora dos diretórios gerenciados ignorado no prune (symlink/junction): ${relKey}`;
            if (!opts.check) {
              console.warn(`[CONFLITO] ${msg}`);
            }
            ctx.conflicts.push(msg);
            ctx.checkIssues.conflicts.push(msg);
            continue;
          }
          ctx.checkIssues.wouldPrune.push(relKey);
          createBackup(absPath, ctx);
          if (!isReadOnly(opts)) {
            unlinkSync(absPath);
            removeEmptyParentDirs(absPath, stopDirs, opts.home);
          }
          ctx.removed.push(absPath);
        }
      }
    }
  } else {
    const orphans = findLegacyOrphans(ctx, installOrca);
    ctx.legacyOrphans = orphans;
    ctx.checkIssues.legacyOrphans = orphans;
    if (opts.pruneLegacy && orphans.length > 0) {
      for (const relKey of orphans) {
        const absPath = fromPosixRel(opts.home, relKey);
        if (!isStrictlyInsideRoot(absPath, managedRoots)) {
          const msg = `Caminho legado fora dos diretórios gerenciados ignorado no prune: ${relKey}`;
          if (!opts.check) {
            console.warn(`[CONFLITO] ${msg}`);
          }
          ctx.conflicts.push(msg);
          ctx.checkIssues.conflicts.push(msg);
          continue;
        }
        if (existsSync(absPath)) {
          if (!isRealPathStrictlyInsideRoot(absPath, managedRoots, opts.home)) {
            const msg = `Caminho real legado fora dos diretórios gerenciados ignorado no prune (symlink/junction): ${relKey}`;
            if (!opts.check) {
              console.warn(`[CONFLITO] ${msg}`);
            }
            ctx.conflicts.push(msg);
            ctx.checkIssues.conflicts.push(msg);
            continue;
          }
          createBackup(absPath, ctx);
          if (!isReadOnly(opts)) {
            unlinkSync(absPath);
            removeEmptyParentDirs(absPath, stopDirs, opts.home);
          }
          ctx.removed.push(absPath);
        }
      }
    }
  }

  // 5. Política global (merge seguro por marcadores)
  if (!opts.noPolicy) {
    const policyBody = readFileSync(join(repoRoot, "policies", "global-policy.md"), "utf8");
    const policyTargets = [
      join(opts.home, ".codex", "AGENTS.md"),
      join(opts.home, ".gemini", "GEMINI.md"),
    ];
    if (existsSync(join(opts.home, ".claude"))) {
      policyTargets.push(join(opts.home, ".claude", "CLAUDE.md"));
    }

    for (const target of policyTargets) {
      mergePolicyBlock(target, policyBody, ctx);
    }
  }

  // Modo --check: relatório somente leitura e código de saída
  if (opts.check) {
    const ci = ctx.checkIssues;
    const hasIssues =
      ci.missing.length > 0 ||
      ci.outdated.length > 0 ||
      ci.userModifiedModels.length > 0 ||
      ci.modelsJsonDiff.length > 0 ||
      ci.wouldPrune.length > 0 ||
      ci.legacyOrphans.length > 0 ||
      ci.policyIssues.length > 0 ||
      ci.conflicts.length > 0;

    console.log("");
    if (!hasIssues) {
      console.log("CHECK OK: tudo atualizado.");
      process.exit(0);
    }

    console.log("CHECK: pendências encontradas:");
    if (ci.missing.length > 0) {
      console.log(`  Ausentes (${ci.missing.length}):`);
      for (const f of ci.missing) console.log(`    - ${f}`);
    }
    if (ci.outdated.length > 0) {
      console.log(`  Desatualizados (${ci.outdated.length}):`);
      for (const f of ci.outdated) console.log(`    - ${f}`);
    }
    if (ci.userModifiedModels.length > 0) {
      console.log(`  Modelos modificados localmente (${ci.userModifiedModels.length}):`);
      for (const f of ci.userModifiedModels) console.log(`    - ${f}`);
    }
    if (ci.modelsJsonDiff.length > 0) {
      console.log("  models.json (mudanças a aplicar no merge):");
      for (const d of ci.modelsJsonDiff) {
        if (d.addedProfiles.length) console.log(`    + perfis: ${d.addedProfiles.join(", ")}`);
        if (d.removedProfiles.length) console.log(`    - perfis: ${d.removedProfiles.join(", ")}`);
        if (d.addedAlts.length) console.log(`    + alternativas: ${d.addedAlts.join(", ")}`);
        if (d.removedAlts.length) console.log(`    - alternativas: ${d.removedAlts.join(", ")}`);
      }
    }
    if (ci.wouldPrune.length > 0) {
      console.log(`  Seriam removidos (prune) (${ci.wouldPrune.length}):`);
      for (const f of ci.wouldPrune) console.log(`    - ${f}`);
    }
    if (ci.legacyOrphans.length > 0) {
      console.log(`  Órfãos legados (${ci.legacyOrphans.length}):`);
      for (const f of ci.legacyOrphans) console.log(`    - ${f}`);
    }
    if (ci.policyIssues.length > 0) {
      console.log(`  Política global (${ci.policyIssues.length}):`);
      for (const p of ci.policyIssues) console.log(`    - ${p}`);
    }
    if (ci.conflicts.length > 0) {
      console.log(`  Conflitos (${ci.conflicts.length}):`);
      for (const c of ci.conflicts) console.log(`    - ${c}`);
    }
    process.exit(1);
  }

  // 6. Grava manifest atomicamente por último
  const sortedFiles = {};
  for (const key of Object.keys(ctx.newManifestFiles).sort()) {
    sortedFiles[key] = ctx.newManifestFiles[key];
  }
  const manifest = {
    version: 1,
    kitCommit: getKitCommit(repoRoot),
    installedAt: new Date().toISOString(),
    files: sortedFiles,
  };
  if (!opts.dryRun) {
    writeFileAtomic(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    rotateBackups(opts.home, opts.keepBackups, opts.dryRun);
  }

  // Resumo
  console.log("");
  console.log("Resumo:");
  console.log(`  - Atualizados/criados: ${ctx.written.length}`);
  console.log(`  - Já atualizados:      ${ctx.unchanged.length}`);
  console.log(`  - Preservados:         ${ctx.preserved.length}`);
  console.log(`  - Removidos (lixo):    ${ctx.removed.length}`);
  console.log(`  - Conflitos/atenção:   ${ctx.conflicts.length}`);

  if (ctx.backedUp.length > 0) {
    console.log(
      `  - Backup salvo em:     ${ctx.backupRoot} (${ctx.backedUp.length} arquivo(s))`,
    );
  }

  if (ctx.modelsJsonChanges) {
    const mc = ctx.modelsJsonChanges;
    console.log("");
    console.log("Merge de models.json:");
    if (mc.addedProfiles.length) console.log(`  + perfis adicionados: ${mc.addedProfiles.join(", ")}`);
    if (mc.removedProfiles.length) console.log(`  - perfis removidos:   ${mc.removedProfiles.join(", ")}`);
    if (mc.addedAlts.length) console.log(`  + alternativas:       ${mc.addedAlts.join(", ")}`);
    if (mc.removedAlts.length) console.log(`  - alternativas:       ${mc.removedAlts.join(", ")}`);
  }

  if (ctx.removed.length > 0) {
    console.log("");
    console.log("Arquivos removidos (com backup):");
    for (const r of ctx.removed) console.log(`  - ${r}`);
  }

  if (ctx.legacyOrphans.length > 0 && !opts.pruneLegacy) {
    console.log("");
    console.log(
      `Órfãos legados detectados (${ctx.legacyOrphans.length}) — use --prune-legacy para removê-los com backup:`,
    );
    for (const o of ctx.legacyOrphans) console.log(`  - ${o}`);
  }

  if (ctx.conflicts.length > 0) {
    console.log("");
    console.log("Conflitos/atenção:");
    for (const c of ctx.conflicts) console.log(`  - ${c}`);
  }

  if (ctx.preserved.length > 0) {
    console.log("");
    console.log(
      "Arquivos de modelos/política preservados (use --force-models para sobrescrever modelos):",
    );
    for (const p of ctx.preserved) {
      console.log(`  - ${p}`);
    }
  }

  console.log("");
  console.log("Próximos passos:");
  if (installT3) {
    console.log(
      `  1. Ajuste os providers/modelos que você usa em ${join(opts.home, ".t3", "workflows", "lib", "models.ts")}`,
    );
    console.log(
      "  2. No T3 Code, garanta que o GitHub MCP esteja conectado para usar Nível 3 (Issues/Planos).",
    );
    console.log(
      '  3. Teste no chat do T3 Code: "$pera-orquestrador explica como você classifica uma tarefa".',
    );
  }
  if (installOrca) {
    console.log(
      `  4. (Opcional - Orca) Ajuste ${join(opts.home, ".agents", "pera", "models.json")} ou rode: node "${join(opts.home, ".agents", "pera", "bin", "pera-model.mjs")}" list`,
    );
  }
}

main();
