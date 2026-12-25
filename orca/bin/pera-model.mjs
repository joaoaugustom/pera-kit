#!/usr/bin/env node
// Resolve e gerencia os 9 perfis canônicos PERA em ~/.agents/pera/models.json para o Orca.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const MODELS_PATH = join(__dirname, "..", "models.json");

function loadModels() {
  return JSON.parse(readFileSync(MODELS_PATH, "utf8"));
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

function usage() {
  console.error(
    [
      "Uso:",
      "  pera-model.mjs list [--json]",
      "  pera-model.mjs get <profile> [--json]",
      "  pera-model.mjs switch <profile> <provider>",
      "",
      "Perfis canônicos:",
      "  orchestratorSimple | orchestratorGeneral",
      "  implementerSimple  | implementerGeneral  | implementerCritical",
      "  readonlySimple     | readonlyGeneral     | readonlyCritical | readonlyComputerUse",
    ].join("\n"),
  );
  process.exit(1);
}

const args = process.argv.slice(2);
const cmd = args[0];
const asJson = args.includes("--json");

if (!cmd || cmd === "--help" || cmd === "-h") {
  usage();
}

const config = loadModels();
const profiles = config.profiles ?? {};

if (cmd === "list") {
  const rows = Object.entries(profiles).map(([name, entry]) => ({
    profile: name,
    agent: entry.active.agent,
    model: entry.active.model,
    effort: entry.active.effort ?? null,
    requiresExistingWorktree: entry.active.agent === "opencode",
    orcaFlags: formatOrcaFlags(entry.active),
    alternatives: Object.keys(entry.alternatives ?? {}),
  }));
  if (asJson) {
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
  const name = args[1];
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
  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(result.orcaFlags);
  }
  process.exit(0);
}

if (cmd === "switch") {
  const name = args[1];
  const provider = args[2];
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
  entry.active = { ...alt };
  writeFileSync(MODELS_PATH, `${JSON.stringify(config, null, 2)}\n`, "utf8");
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

usage();
