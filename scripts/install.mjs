#!/usr/bin/env node
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

const POLICY_START = "<!-- PERA-POLICY:START -->";
const POLICY_END = "<!-- PERA-POLICY:END -->";

function parseArgs(argv) {
  const opts = {
    onlyT3: false,
    onlyOrca: false,
    forceModels: false,
    noPolicy: false,
    dryRun: false,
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
    else if (arg === "--help" || arg === "-h") opts.help = true;
    else if (arg === "--home" && argv[i + 1]) {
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
  --only-t3       Instala apenas T3 Code + Skills + Política Global (pula Orca)
  --only-orca     Instala apenas Orca + Skills + Política Global (pula T3 Code)
  --force-models  Sobrescreve models.ts / models.json mesmo se já existirem
  --no-policy     Não altera AGENTS.md / GEMINI.md / CLAUDE.md
  --dry-run       Mostra o que seria feito sem escrever arquivos
  --home <dir>    Define um diretório home alternativo (útil para testes)
  -h, --help      Exibe esta ajuda
`);
}

function timestampSlug() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

function ensureDir(dirPath, dryRun) {
  if (!dryRun) mkdirSync(dirPath, { recursive: true });
}

function sameContent(pathA, pathB) {
  if (!existsSync(pathA) || !existsSync(pathB)) return false;
  return readFileSync(pathA).equals(readFileSync(pathB));
}

function createBackup(targetPath, backupRoot, homeDir, dryRun) {
  if (!existsSync(targetPath)) return;
  const rel = targetPath.startsWith(homeDir)
    ? targetPath.slice(homeDir.length).replace(/^[/\\]+/, "")
    : targetPath.replace(/^[/\\]+/, "");
  const dest = join(backupRoot, rel);
  if (!dryRun) {
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(targetPath, dest);
  }
}

function installFile(src, dest, ctx, options = {}) {
  const { preserveIfExists = false, executable = false } = options;

  if (!existsSync(src)) {
    throw new Error(`Arquivo de origem ausente no kit: ${src}`);
  }

  if (preserveIfExists && existsSync(dest) && !ctx.opts.forceModels) {
    ctx.preserved.push(dest);
    return;
  }

  if (sameContent(src, dest)) {
    ctx.unchanged.push(dest);
    return;
  }

  if (existsSync(dest)) {
    createBackup(dest, ctx.backupRoot, ctx.opts.home, ctx.opts.dryRun);
    ctx.backedUp.push(dest);
  }

  ensureDir(dirname(dest), ctx.opts.dryRun);
  if (!ctx.opts.dryRun) {
    copyFileSync(src, dest);
    if (executable && process.platform !== "win32") {
      chmodSync(dest, 0o755);
    }
  }
  ctx.written.push(dest);
}

function mergePolicyBlock(targetPath, policyBody, ctx) {
  const wrapped = `${POLICY_START}\n${policyBody.trim()}\n${POLICY_END}\n`;
  const existed = existsSync(targetPath);
  const current = existed ? readFileSync(targetPath, "utf8") : "";

  let next;
  const startIdx = current.indexOf(POLICY_START);
  const endIdx = current.indexOf(POLICY_END);

  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const before = current.slice(0, startIdx).trimEnd();
    const after = current.slice(endIdx + POLICY_END.length).trimStart();
    next = [before, wrapped.trimEnd(), after].filter(Boolean).join("\n\n") + "\n";
  } else if (current.trim().length > 0) {
    next = `${current.trimEnd()}\n\n${wrapped}`;
  } else {
    next = wrapped;
  }

  if (existed && current === next) {
    ctx.unchanged.push(targetPath);
    return;
  }

  if (existed) {
    createBackup(targetPath, ctx.backupRoot, ctx.opts.home, ctx.opts.dryRun);
    ctx.backedUp.push(targetPath);
  }

  ensureDir(dirname(targetPath), ctx.opts.dryRun);
  if (!ctx.opts.dryRun) {
    writeFileSync(targetPath, next, "utf8");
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
      console.warn(
        `[AVISO] Não foi possível interpretar JSON existente em ${targetPath}; pulando merge automático.`,
      );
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

  if (existed) {
    createBackup(targetPath, ctx.backupRoot, ctx.opts.home, ctx.opts.dryRun);
    ctx.backedUp.push(targetPath);
  }

  ensureDir(dirname(targetPath), ctx.opts.dryRun);
  if (!ctx.opts.dryRun) {
    writeFileSync(targetPath, nextJson, "utf8");
  }
  ctx.written.push(targetPath);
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

  const ctx = {
    opts,
    backupRoot: join(opts.home, ".pera-backups", timestampSlug()),
    written: [],
    unchanged: [],
    preserved: [],
    backedUp: [],
  };

  console.log(
    `==> Instalando PERA Kit em ${opts.home}${opts.dryRun ? " (DRY-RUN)" : ""}`,
  );

  // 1. Skills compartilhadas (sempre instaladas)
  const skillsSrcDir = join(repoRoot, "skills");
  for (const skillName of readdirSync(skillsSrcDir)) {
    const srcSkillFile = join(skillsSrcDir, skillName, "SKILL.md");
    if (!existsSync(srcSkillFile)) continue;
    const destSkillFile = join(
      opts.home,
      ".agents",
      "skills",
      skillName,
      "SKILL.md",
    );
    installFile(srcSkillFile, destSkillFile, ctx);
  }

  // 2. T3 Code workflows + guia + registro de skills do Gemini/Antigravity
  if (installT3) {
    const t3Files = [
      ["t3/workflows/nivel-2.ts", ".t3/workflows/nivel-2.ts", false],
      [
        "t3/workflows/nivel-3-fase-3-tdd.ts",
        ".t3/workflows/nivel-3-fase-3-tdd.ts",
        false,
      ],
      [
        "t3/workflows/nivel-3-fase-3-sem-tdd.ts",
        ".t3/workflows/nivel-3-fase-3-sem-tdd.ts",
        false,
      ],
      ["t3/workflows/lib/prompts.ts", ".t3/workflows/lib/prompts.ts", false],
      ["t3/workflows/lib/models.ts", ".t3/workflows/lib/models.ts", true],
      ["t3/GUIA-PERA-T3CODE.md", ".t3/GUIA-PERA-T3CODE.md", false],
    ];

    for (const [relSrc, relDest, preserveIfExists] of t3Files) {
      installFile(join(repoRoot, relSrc), join(opts.home, relDest), ctx, {
        preserveIfExists,
      });
    }

    mergeGeminiSkillsJson(
      join(opts.home, ".gemini", "config", "skills.json"),
      ctx,
    );
  }

  // 3. Orca (scripts + BOT-SOUL + models.json)
  if (installOrca) {
    const orcaFiles = [
      ["orca/README.md", ".agents/pera/README.md", false, false],
      ["orca/BOT-SOUL.md", ".agents/pera/BOT-SOUL.md", false, false],
      ["orca/models.json", ".agents/pera/models.json", true, false],
      [
        "orca/bin/pera-model.mjs",
        ".agents/pera/bin/pera-model.mjs",
        false,
        true,
      ],
      [
        "orca/bin/pera-git-guard.mjs",
        ".agents/pera/bin/pera-git-guard.mjs",
        false,
        true,
      ],
    ];

    for (const [relSrc, relDest, preserveIfExists, executable] of orcaFiles) {
      installFile(join(repoRoot, relSrc), join(opts.home, relDest), ctx, {
        preserveIfExists,
        executable,
      });
    }
  }

  // 4. Política global (merge seguro por marcadores)
  if (!opts.noPolicy) {
    const policyBody = readFileSync(
      join(repoRoot, "policies", "global-policy.md"),
      "utf8",
    );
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

  // Resumo
  console.log("");
  console.log("Resumo:");
  console.log(`  - Atualizados/criados: ${ctx.written.length}`);
  console.log(`  - Já atualizados:      ${ctx.unchanged.length}`);
  console.log(`  - Preservados:         ${ctx.preserved.length}`);

  if (ctx.backedUp.length > 0) {
    console.log(
      `  - Backup salvo em:     ${ctx.backupRoot} (${ctx.backedUp.length} arquivo(s))`,
    );
  }

  if (ctx.preserved.length > 0) {
    console.log("");
    console.log(
      "Arquivos de modelos preservados (use --force-models se quiser sobrescrever):",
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
