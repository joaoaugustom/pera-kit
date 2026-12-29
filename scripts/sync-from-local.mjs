#!/usr/bin/env node
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { homedir } from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { auditRepo } from "./audit-privacy.mjs";

const args = new Set(process.argv.slice(2));
const skipModels = args.has("--skip-models");

if (args.has("--help") || args.has("-h")) {
  console.log(`Uso: node scripts/sync-from-local.mjs [--skip-models]

Sincroniza arquivos da sua máquina local para este repositório usando uma allowlist
estrita (sem nunca copiar settings.json, tokens, AGENTS.md bruto ou dados pessoais)
e executa a auditoria de privacidade ao final.

Opções:
  --skip-models   Não sobrescreve t3/workflows/lib/models.ts nem orca/models.json
`);
  process.exit(0);
}

const repoRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const home = homedir();

const ALLOWLIST = [
  // Guia PERA compartilhado
  { src: ".agents/pera/GUIA-PERA.md", dest: "GUIA-PERA.md" },

  // T3 Code workflows
  { src: ".t3/workflows/nivel-2.ts", dest: "t3/workflows/nivel-2.ts" },
  {
    src: ".t3/workflows/nivel-3-fase-3-tdd.ts",
    dest: "t3/workflows/nivel-3-fase-3-tdd.ts",
  },
  {
    src: ".t3/workflows/nivel-3-fase-3-sem-tdd.ts",
    dest: "t3/workflows/nivel-3-fase-3-sem-tdd.ts",
  },
  { src: ".t3/workflows/lib/prompts.ts", dest: "t3/workflows/lib/prompts.ts" },
  {
    src: ".t3/workflows/lib/models.ts",
    dest: "t3/workflows/lib/models.ts",
    isModel: true,
  },

  // Orca PERA
  { src: ".agents/pera/BOT-SOUL.md", dest: "orca/BOT-SOUL.md" },
  { src: ".agents/pera/models.json", dest: "orca/models.json", isModel: true },
  {
    src: ".agents/pera/bin/pera-model.mjs",
    dest: "orca/bin/pera-model.mjs",
  },
  {
    src: ".agents/pera/bin/pera-git-guard.mjs",
    dest: "orca/bin/pera-git-guard.mjs",
  },
  {
    src: ".agents/pera/bin/pera-server.mjs",
    dest: "orca/bin/pera-server.mjs",
  },
  {
    src: ".agents/pera/bin/pera-auth-fetch.mjs",
    dest: "orca/bin/pera-auth-fetch.mjs",
  },
];

const KIT_SKILLS = [
  "pera-orquestrador",
  "pera-fase-1",
  "pera-fase-2",
  "pera-models",
  "pera-review",
];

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

function removeEmptyParentDirs(filePath, stopDir) {
  const stop = resolve(stopDir);
  let dir = dirname(resolve(filePath));
  while (dir !== stop) {
    if (!existsSync(dir) || readdirSync(dir).length > 0) break;
    rmSync(dir, { recursive: true, force: true });
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
}

let copied = 0;
let skipped = 0;
let removed = 0;

for (const item of ALLOWLIST) {
  if (item.isModel && skipModels) {
    skipped++;
    continue;
  }

  const srcPath = join(home, item.src);
  const destPath = join(repoRoot, item.dest);

  if (!existsSync(srcPath)) {
    console.warn(`[AVISO] Origem não encontrada localmente, pulando: ${srcPath}`);
    skipped++;
    continue;
  }

  mkdirSync(dirname(destPath), { recursive: true });
  copyFileSync(srcPath, destPath);
  copied++;
}

// Sincroniza o diretório inteiro de cada skill do kit (e remove arquivos que não existem mais localmente)
for (const skillName of KIT_SKILLS) {
  const localSkillDir = join(home, ".agents", "skills", skillName);
  const repoSkillDir = join(repoRoot, "skills", skillName);

  if (!existsSync(localSkillDir)) {
    console.warn(`[AVISO] Skill não encontrada localmente, pulando: ${localSkillDir}`);
    skipped++;
    continue;
  }

  const localFiles = walkFilesRecursive(localSkillDir);
  const localSet = new Set(localFiles);

  for (const rel of localFiles) {
    const srcPath = join(localSkillDir, ...rel.split("/"));
    const destPath = join(repoSkillDir, ...rel.split("/"));
    mkdirSync(dirname(destPath), { recursive: true });
    copyFileSync(srcPath, destPath);
    copied++;
  }

  if (existsSync(repoSkillDir)) {
    for (const rel of walkFilesRecursive(repoSkillDir)) {
      if (!localSet.has(rel)) {
        const destPath = join(repoSkillDir, ...rel.split("/"));
        unlinkSync(destPath);
        removeEmptyParentDirs(destPath, repoSkillDir);
        removed++;
      }
    }
  }
}

console.log(
  `==> Sincronização concluída (${copied} arquivo(s) copiados, ${removed} removidos, ${skipped} pulados).`,
);

// Checagem de compatibilidade Windows em prompts.ts
const promptsPath = join(repoRoot, "t3", "workflows", "lib", "prompts.ts");
if (existsSync(promptsPath)) {
  const promptsContent = readFileSync(promptsPath, "utf8");
  if (!promptsContent.includes('process.platform === "win32"')) {
    console.warn(
      "[AVISO] t3/workflows/lib/prompts.ts não contém fallback win32 em resolveT3Binary(). Revise antes de publicar para manter compatibilidade com Windows.",
    );
  }
}

// Auditoria automática de privacidade
const audit = auditRepo(repoRoot);
if (audit.findings.length > 0) {
  console.error(
    `\n[BLOQUEADO] Auditoria de privacidade encontrou ${audit.findings.length} achado(s):`,
  );
  for (const f of audit.findings) {
    const loc = f.line > 0 ? `${f.file}:${f.line}` : f.file;
    console.error(`  - ${loc} [${f.rule}] -> "${f.match}"`);
  }
  console.error(
    "\nRemova os dados sensíveis/pessoais acima antes de fazer commit ou push.",
  );
  process.exit(1);
}

console.log(
  `[OK] Auditoria de privacidade aprovada (${audit.scannedFiles} arquivos limpos).`,
);

try {
  const status = execFileSync("git", ["status", "--short"], {
    cwd: repoRoot,
    encoding: "utf8",
  }).trim();
  if (status) {
    console.log("\nMudanças pendentes no Git:\n" + status);
    console.log(
      '\nRevise com "git diff" e, se estiver tudo certo, faça "git add -A && git commit && git push".',
    );
  } else {
    console.log("\nNenhuma alteração detectada no repositório.");
  }
} catch {
  // Repo pode ainda não estar inicializado
}
