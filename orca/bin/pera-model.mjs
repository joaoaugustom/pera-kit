#!/usr/bin/env node
// Resolve e gerencia os 10 perfis canônicos PERA em ~/.agents/pera/models.json para o Orca.

import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const MODELS_PATH = process.env.PERA_MODELS_PATH || join(__dirname, "..", "models.json");

const VALID_AGENTS = new Set(["codex", "antigravity", "claude", "opencode"]);
const VALID_EFFORTS = new Set(["minimal", "low", "medium", "high", "xhigh", "max"]);
const SWITCH_ALL_PROTECTED_PROFILES = new Set(["readonlyResearch"]);

function loadModels() {
  return JSON.parse(readFileSync(MODELS_PATH, "utf8"));
}

function saveModelsAtomic(config) {
  const dir = dirname(MODELS_PATH);
  const tmpPath = join(dir, `${basename(MODELS_PATH)}.tmp-${process.pid}`);
  const content = `${JSON.stringify(config, null, 2)}\n`;
  writeFileSync(tmpPath, content, "utf8");
  try {
    renameSync(tmpPath, MODELS_PATH);
  } catch (err) {
    try {
      unlinkSync(tmpPath);
    } catch {
      // Ignora falha na limpeza do temporário
    }
    throw err;
  }
}

function validateActive(active, { force = false } = {}) {
  const errors = [];
  if (!active || typeof active !== "object") {
    return ["Configuração active inválida."];
  }
  if (typeof active.agent !== "string" || active.agent.trim() === "") {
    errors.push("agent deve ser uma string não vazia.");
  } else if (!VALID_AGENTS.has(active.agent) && !force) {
    errors.push(
      `agent "${active.agent}" desconhecido. Permitidos: ${[...VALID_AGENTS].join(", ")} (use --force para permitir).`,
    );
  }
  if (typeof active.model !== "string" || active.model.trim() === "") {
    errors.push("model deve ser uma string não vazia.");
  }
  if (active.effort !== undefined && active.effort !== null) {
    if (typeof active.effort !== "string" || !VALID_EFFORTS.has(active.effort)) {
      errors.push(
        `effort "${active.effort}" inválido. Permitidos: ${[...VALID_EFFORTS].join(", ")} ou none/ausente.`,
      );
    }
  }
  return errors;
}

function formatOrcaFlags(active) {
  const parts = ["--agent", active.agent];
  if (active.model) {
    parts.push("--model", active.model);
    if (active.effort) {
      parts.push("--effort", active.effort);
    }
  }
  return parts.join(" ");
}

function formatActiveShort(active) {
  const eff = active.effort ? ` (${active.effort})` : "";
  return `${active.agent} / ${active.model}${eff}`;
}

function usage() {
  console.error(
    [
      "Uso:",
      "  pera-model.mjs                                  (menu interativo em terminal TTY)",
      "  pera-model.mjs list [--json]",
      "  pera-model.mjs get <profile> [--json]",
      "  pera-model.mjs switch <profile> <provider> [--force]",
      "  pera-model.mjs switch-all <provider> [--dry-run] [--force] [--json]",
      "  pera-model.mjs set <profile> [--agent X] [--model Y] [--effort Z|none] [--save-alt [nome]] [--force] [--json]",
      "",
      "Variáveis de ambiente:",
      "  PERA_MODELS_PATH  Caminho alternativo para models.json (padrão: ../models.json)",
      "",
      "Perfis canônicos:",
      "  orchestratorSimple | orchestratorGeneral",
      "  implementerSimple  | implementerGeneral  | implementerCritical",
      "  readonlySimple     | readonlyGeneral     | readonlyCritical | readonlyComputerUse | readonlyResearch",
    ].join("\n"),
  );
  process.exit(1);
}

function parsePositionalAndFlags(rawArgs, allowedFlags) {
  const positionals = [];
  const flags = new Set();
  for (const arg of rawArgs) {
    if (arg.startsWith("--")) {
      if (!allowedFlags.has(arg)) {
        return { error: `Flag desconhecida: ${arg}` };
      }
      flags.add(arg);
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags };
}

function parseSetArgs(rest) {
  const opts = {
    agent: undefined,
    model: undefined,
    effort: undefined,
    saveAlt: false,
    saveAltName: undefined,
    force: false,
    json: false,
  };
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === "--agent") {
      const next = rest[i + 1];
      if (next === undefined || next.trim() === "" || next.startsWith("--")) {
        return { error: "Falta valor para --agent." };
      }
      opts.agent = rest[++i];
    } else if (arg === "--model") {
      const next = rest[i + 1];
      if (next === undefined || next.trim() === "" || next.startsWith("--")) {
        return { error: "Falta valor para --model." };
      }
      opts.model = rest[++i];
    } else if (arg === "--effort") {
      const next = rest[i + 1];
      if (next === undefined || next.trim() === "" || next.startsWith("--")) {
        return { error: "Falta valor para --effort." };
      }
      opts.effort = rest[++i];
    } else if (arg === "--save-alt") {
      opts.saveAlt = true;
      const next = rest[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        opts.saveAltName = rest[++i];
      }
    } else if (arg === "--force") {
      opts.force = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else {
      return { error: `Flag desconhecida: ${arg}` };
    }
  }
  return { opts };
}

function runSwitchAll(config, profiles, provider, { dryRun = false, force = false, asJson: jsonOut = false } = {}) {
  if (!provider) {
    console.error("Informe o provider para switch-all.");
    usage();
  }
  const switched = [];
  const skipped = [];
  const protectedSkipped = [];

  for (const [name, entry] of Object.entries(profiles)) {
    if (SWITCH_ALL_PROTECTED_PROFILES.has(name)) {
      skipped.push(name);
      protectedSkipped.push(name);
      continue;
    }
    const alt = entry.alternatives?.[provider];
    if (!alt) {
      skipped.push(name);
      continue;
    }
    const errors = validateActive(alt, { force });
    if (errors.length > 0) {
      console.error(`Alternativa "${provider}" inválida para ${name}: ${errors.join(" ")}`);
      process.exit(1);
    }
    const from = { ...entry.active };
    const to = { ...alt };
    if (!dryRun) {
      entry.active = to;
    }
    switched.push({
      profile: name,
      from,
      active: to,
      orcaFlags: formatOrcaFlags(to),
    });
  }

  if (!dryRun && switched.length > 0) {
    saveModelsAtomic(config);
  }

  if (jsonOut) {
    console.log(JSON.stringify({ switched, skipped }, null, 2));
  } else {
    const prefix = dryRun ? "[dry-run] " : "";
    if (switched.length === 0) {
      console.log(`${prefix}Nenhum perfil possui alternativa "${provider}".`);
    } else {
      console.log(`${prefix}Perfis alterados para "${provider}" (${switched.length}):`);
      for (const item of switched) {
        console.log(`  ${item.profile.padEnd(20)} -> ${formatActiveShort(item.active)}`);
      }
    }
    if (skipped.length > 0) {
      const details = skipped.map((name) =>
        protectedSkipped.includes(name) ? `${name} (protegido de switch-all)` : name,
      );
      console.log(`\nIgnorados (${skipped.length}):`);
      console.log(`  ${details.join(", ")}`);
    }
  }
}

async function runInteractive() {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    while (true) {
      const config = loadModels();
      const profiles = config.profiles ?? {};
      const names = Object.keys(profiles);

      console.log("\n=== PERA Model Manager ===");
      console.log(`Arquivo: ${MODELS_PATH}\n`);
      names.forEach((name, idx) => {
        const entry = profiles[name];
        const tag = SWITCH_ALL_PROTECTED_PROFILES.has(name) ? " [protegido de switch-all]" : "";
        console.log(`  ${String(idx + 1).padStart(2)}. ${name.padEnd(20)} -> ${formatActiveShort(entry.active)}${tag}`);
      });
      const allIdx = names.length + 1;
      const exitIdx = names.length + 2;
      console.log(`  ${String(allIdx).padStart(2)}. todos (switch-all)`);
      console.log(`  ${String(exitIdx).padStart(2)}. sair`);

      const choiceRaw = (await rl.question("\nEscolha uma opção: ")).trim();
      const choice = Number.parseInt(choiceRaw, 10);

      if (choice === exitIdx || choiceRaw.toLowerCase() === "sair" || choiceRaw === "q") {
        console.log("Saindo.");
        break;
      }

      if (choice === allIdx || choiceRaw.toLowerCase() === "todos") {
        const providers = new Set();
        for (const entry of Object.values(profiles)) {
          for (const key of Object.keys(entry.alternatives ?? {})) {
            providers.add(key);
          }
        }
        const provList = [...providers];
        console.log("\nProviders disponíveis:");
        provList.forEach((p, idx) => console.log(`  ${idx + 1}. ${p}`));
        const provRaw = (await rl.question("Escolha o provider (número ou nome): ")).trim();
        const provIdx = Number.parseInt(provRaw, 10);
        const provider = Number.isNaN(provIdx) ? provRaw : provList[provIdx - 1];
        if (!provider || !providers.has(provider)) {
          console.log(`Provider inválido: ${provRaw || "(vazio)"}`);
          continue;
        }
        const confirm = (await rl.question(`Trocar todos os perfis compatíveis para "${provider}"? (s/N): `)).trim();
        if (confirm.toLowerCase() !== "s") {
          console.log("Cancelado.");
          continue;
        }
        runSwitchAll(config, profiles, provider, { dryRun: false, asJson: false });
        continue;
      }

      if (Number.isNaN(choice) || choice < 1 || choice > names.length) {
        console.log("Opção inválida.");
        continue;
      }

      const profileName = names[choice - 1];
      const entry = profiles[profileName];
      const before = { ...entry.active };
      const altKeys = Object.keys(entry.alternatives ?? {});

      console.log(`\nPerfil: ${profileName}`);
      console.log(`Atual:  ${formatActiveShort(before)}`);
      console.log("\nAlternativas:");
      altKeys.forEach((k, idx) => {
        console.log(`  ${idx + 1}. ${k.padEnd(12)} -> ${formatActiveShort(entry.alternatives[k])}`);
      });
      const customIdx = altKeys.length + 1;
      console.log(`  ${customIdx}. personalizado`);

      const provRaw = (await rl.question("Escolha uma alternativa (número): ")).trim();
      const provChoice = Number.parseInt(provRaw, 10);

      let nextActive;
      let force = false;
      if (provChoice === customIdx) {
        const agent = (await rl.question(`Agent (${[...VALID_AGENTS].join(", ")}): `)).trim();
        const model = (await rl.question("Model: ")).trim();
        nextActive = { agent, model };
        if (before.effort) {
          nextActive.effort = before.effort;
        }
        if (!VALID_AGENTS.has(agent) && agent !== "") {
          const allow = (await rl.question(`Agent "${agent}" não é padrão. Permitir mesmo assim? (s/N): `)).trim();
          force = allow.toLowerCase() === "s";
        }
      } else if (!Number.isNaN(provChoice) && provChoice >= 1 && provChoice <= altKeys.length) {
        nextActive = { ...entry.alternatives[altKeys[provChoice - 1]] };
      } else {
        console.log("Alternativa inválida.");
        continue;
      }

      const efforts = [...VALID_EFFORTS];
      console.log(`\nEffort (atual: ${nextActive.effort ?? "nenhum"}):`);
      console.log(`  Enter = manter (${nextActive.effort ?? "nenhum"})`);
      console.log(`  Opções: ${efforts.join(", ")}, nenhum`);
      const effRaw = (await rl.question("Novo effort: ")).trim();
      if (effRaw !== "") {
        if (effRaw.toLowerCase() === "nenhum" || effRaw.toLowerCase() === "none") {
          delete nextActive.effort;
        } else {
          nextActive.effort = effRaw;
        }
      }

      const errors = validateActive(nextActive, { force });
      if (errors.length > 0) {
        console.log(`\nErro de validação: ${errors.join(" ")}`);
        continue;
      }

      console.log("\nResumo da alteração:");
      console.log(`  Antes:  ${formatActiveShort(before)}`);
      console.log(`  Depois: ${formatActiveShort(nextActive)}`);
      const confirm = (await rl.question("Confirmar? (s/N): ")).trim();
      if (confirm.toLowerCase() !== "s") {
        console.log("Cancelado.");
        continue;
      }

      entry.active = nextActive;
      saveModelsAtomic(config);
      console.log(`Salvo: ${profileName} -> ${formatActiveShort(nextActive)}`);
    }
  } finally {
    rl.close();
  }
}

const args = process.argv.slice(2);
const cmd = args[0];
const asJson = args.includes("--json");

if (!cmd) {
  if (process.stdin.isTTY && process.stdout.isTTY) {
    await runInteractive();
    process.exit(0);
  }
  usage();
}

if (cmd === "--help" || cmd === "-h") {
  usage();
}

const config = loadModels();
const profiles = config.profiles ?? {};

if (cmd === "list") {
  const { error, flags } = parsePositionalAndFlags(args.slice(1), new Set(["--json"]));
  if (error) {
    console.error(error);
    process.exit(1);
  }
  const rows = Object.entries(profiles).map(([name, entry]) => ({
    profile: name,
    agent: entry.active.agent,
    model: entry.active.model,
    effort: entry.active.effort ?? null,
    requiresExistingWorktree: entry.active.agent === "opencode",
    orcaFlags: formatOrcaFlags(entry.active),
    alternatives: Object.keys(entry.alternatives ?? {}),
  }));
  if (flags.has("--json")) {
    console.log(JSON.stringify(rows, null, 2));
  } else {
    for (const r of rows) {
      const eff = r.effort ? ` (${r.effort})` : "";
      const wtNote = r.requiresExistingWorktree ? " [req. worktree existente]" : "";
      console.log(`${r.profile.padEnd(20)} -> ${r.agent} / ${r.model}${eff}${wtNote}`);
    }
  }
  process.exit(0);
}

if (cmd === "get") {
  const { error, positionals, flags } = parsePositionalAndFlags(args.slice(1), new Set(["--json"]));
  if (error) {
    console.error(error);
    process.exit(1);
  }
  const name = positionals[0];
  if (!name || !profiles[name]) {
    console.error(`Perfil desconhecido: ${name ?? "(vazio)"}`);
    usage();
  }
  const entry = profiles[name];
  const result = {
    profile: name,
    role: entry.role,
    agent: entry.active.agent,
    model: entry.active.model,
    effort: entry.active.effort ?? null,
    requiresExistingWorktree: entry.active.agent === "opencode",
    orcaFlags: formatOrcaFlags(entry.active),
  };
  if (flags.has("--json")) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(result.orcaFlags);
  }
  process.exit(0);
}

if (cmd === "switch") {
  const { error, positionals, flags } = parsePositionalAndFlags(args.slice(1), new Set(["--force"]));
  if (error) {
    console.error(error);
    process.exit(1);
  }
  const name = positionals[0];
  const provider = positionals[1];
  const force = flags.has("--force");
  if (!name || !profiles[name]) {
    console.error(`Perfil desconhecido: ${name ?? "(vazio)"}`);
    usage();
  }
  const entry = profiles[name];
  const alt = entry.alternatives?.[provider];
  if (!alt) {
    const avail = Object.keys(entry.alternatives ?? {}).join(", ");
    console.error(`Alternativa "${provider ?? ""}" não existe para ${name}. Disponíveis: ${avail}`);
    process.exit(1);
  }
  const errors = validateActive(alt, { force });
  if (errors.length > 0) {
    console.error(`Alternativa "${provider}" inválida para ${name}: ${errors.join(" ")}`);
    process.exit(1);
  }
  entry.active = { ...alt };
  saveModelsAtomic(config);
  console.log(
    JSON.stringify(
      {
        switched: true,
        profile: name,
        active: entry.active,
        orcaFlags: formatOrcaFlags(entry.active),
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

if (cmd === "switch-all") {
  const { error, positionals, flags } = parsePositionalAndFlags(
    args.slice(1),
    new Set(["--dry-run", "--force", "--json"]),
  );
  if (error) {
    console.error(error);
    process.exit(1);
  }
  const provider = positionals[0];
  const dryRun = flags.has("--dry-run");
  const force = flags.has("--force");
  runSwitchAll(config, profiles, provider, { dryRun, force, asJson: flags.has("--json") });
  process.exit(0);
}

if (cmd === "set") {
  const name = args[1];
  if (!name || !profiles[name]) {
    console.error(`Perfil desconhecido: ${name ?? "(vazio)"}`);
    usage();
  }
  const { opts, error } = parseSetArgs(args.slice(2));
  if (error) {
    console.error(error);
    process.exit(1);
  }
  if (opts.agent === undefined && opts.model === undefined && opts.effort === undefined) {
    console.error("Informe ao menos uma opção: --agent, --model ou --effort.");
    process.exit(1);
  }

  const entry = profiles[name];
  const current = { ...entry.active };
  const next = { ...current };

  if (opts.agent !== undefined) {
    if (opts.agent !== current.agent && opts.model === undefined) {
      console.error(
        `Ao trocar --agent de "${current.agent}" para "${opts.agent}", informe também --model (modelos são específicos do provider).`,
      );
      process.exit(1);
    }
    next.agent = opts.agent;
  }
  if (opts.model !== undefined) {
    next.model = opts.model;
  }
  if (opts.effort !== undefined) {
    if (opts.effort === "none") {
      delete next.effort;
    } else {
      next.effort = opts.effort;
    }
  }

  const errors = validateActive(next, { force: opts.force });
  if (errors.length > 0) {
    console.error(`Configuração inválida: ${errors.join(" ")}`);
    process.exit(1);
  }

  entry.active = next;
  let savedAltKey = null;
  if (opts.saveAlt) {
    savedAltKey = opts.saveAltName || next.agent;
    if (!entry.alternatives || typeof entry.alternatives !== "object") {
      entry.alternatives = {};
    }
    entry.alternatives[savedAltKey] = { ...next };
  }

  saveModelsAtomic(config);

  const result = {
    updated: true,
    profile: name,
    active: next,
    orcaFlags: formatOrcaFlags(next),
    ...(savedAltKey ? { savedAlternative: savedAltKey } : {}),
  };

  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`${name} -> ${formatActiveShort(next)}`);
    if (savedAltKey) {
      console.log(`Alternativa "${savedAltKey}" salva.`);
    }
  }
  process.exit(0);
}

usage();
