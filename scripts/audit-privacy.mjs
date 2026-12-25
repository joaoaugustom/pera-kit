#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { userInfo } from "node:os";
import { fileURLToPath } from "node:url";

const IGNORED_DIRS = new Set([".git", "node_modules", ".pera-backups"]);
const SELF_RELATIVE_PATH = "scripts/audit-privacy.mjs";

const FORBIDDEN_FILENAMES = [
  /^\.DS_Store$/i,
  /^Thumbs\.db$/i,
  /^\.env(\..+)?$/i,
  /^settings\.json$/i,
  /^usage-host-id$/i,
  /\.(pem|key|p12|pfx)$/i,
];

const GENERIC_USERNAMES = new Set([
  "root",
  "user",
  "admin",
  "administrator",
  "runner",
  "ubuntu",
  "vscode",
  "codespace",
  "ci",
  "github",
]);

function loadPrivateTerms(repoRoot) {
  const terms = [];
  const envTerms = process.env.PERA_AUDIT_PRIVATE_TERMS;
  if (envTerms) {
    for (const raw of envTerms.split(",")) {
      const cleaned = raw.trim();
      if (cleaned) terms.push(cleaned);
    }
  }

  const termsFile = join(repoRoot, ".pera-private-terms");
  if (existsSync(termsFile)) {
    const content = readFileSync(termsFile, "utf8");
    for (const line of content.split(/\r?\n/)) {
      const cleaned = line.trim();
      if (cleaned && !cleaned.startsWith("#")) {
        terms.push(cleaned);
      }
    }
  }

  return [...new Set(terms)];
}

function buildContentRules(repoRoot) {
  const rules = [
    {
      name: "Absolute macOS user path",
      regex: /\/Users\/(?!seu-usuario\b|your-user\b|<user>\b)[A-Za-z0-9._-]+/g,
    },
    {
      name: "Absolute Linux user path",
      regex: /\/home\/(?!seu-usuario\b|your-user\b|<user>\b)[A-Za-z0-9._-]+/g,
    },
    {
      name: "Absolute Windows user path",
      regex:
        /[A-Za-z]:(?:\\\\|\\|\/)Users(?:\\\\|\\|\/)(?!seu-usuario\b|your-user\b|<user>\b)[A-Za-z0-9._-]+/gi,
    },
    {
      name: "GitHub classic token",
      regex: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
    },
    {
      name: "GitHub fine-grained token",
      regex: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
    },
    {
      name: "API secret key (sk-...)",
      regex: /\bsk-[A-Za-z0-9_-]{20,}\b/g,
    },
    {
      name: "AWS Access Key ID",
      regex: /\bAKIA[0-9A-Z]{16}\b/g,
    },
    {
      name: "Google API Key",
      regex: /\bAIza[0-9A-Za-z_-]{35}\b/g,
    },
    {
      name: "Private key block",
      regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
    },
    {
      name: "Bearer token literal",
      regex: /\bBearer\s+[A-Za-z0-9._-]{25,}\b/g,
    },
  ];

  const privateTerms = loadPrivateTerms(repoRoot);
  if (privateTerms.length > 0) {
    const escapedTerms = privateTerms.map((t) =>
      t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    );
    rules.push({
      name: "Private term (.pera-private-terms / PERA_AUDIT_PRIVATE_TERMS)",
      regex: new RegExp(`\\b(${escapedTerms.join("|")})\\b`, "gi"),
    });
  }

  try {
    const currentUser = userInfo().username;
    if (
      currentUser &&
      currentUser.length > 3 &&
      !GENERIC_USERNAMES.has(currentUser.toLowerCase())
    ) {
      const escaped = currentUser.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      rules.push({
        name: "Local OS username",
        regex: new RegExp(`(?<!github\\.com\\/)\\b${escaped}\\b(?!\\/pera-kit)`, "gi"),
      });
    }
  } catch {
    // Ignore if OS username cannot be resolved in restricted environments
  }

  return rules;
}

function walk(dir, results = []) {
  for (const entry of readdirSync(dir)) {
    if (IGNORED_DIRS.has(entry)) continue;
    const fullPath = join(dir, entry);
    const st = statSync(fullPath);
    if (st.isDirectory()) {
      walk(fullPath, results);
    } else if (st.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

export function auditRepo(repoRoot) {
  const root = resolve(repoRoot);
  const files = walk(root);
  const rules = buildContentRules(root);
  const findings = [];

  for (const filePath of files) {
    const relPath = relative(root, filePath).replace(/\\/g, "/");
    const name = basename(filePath);

    for (const pattern of FORBIDDEN_FILENAMES) {
      if (pattern.test(name)) {
        findings.push({
          file: relPath,
          line: 0,
          rule: "Forbidden filename",
          match: name,
        });
      }
    }

    if (relPath === SELF_RELATIVE_PATH || relPath === ".pera-private-terms") {
      continue;
    }

    let content;
    try {
      content = readFileSync(filePath, "utf8");
    } catch {
      continue;
    }

    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const lineText = lines[i];
      for (const rule of rules) {
        rule.regex.lastIndex = 0;
        const match = rule.regex.exec(lineText);
        if (match) {
          findings.push({
            file: relPath,
            line: i + 1,
            rule: rule.name,
            match: match[0],
          });
        }
      }
    }
  }

  return {
    scannedFiles: files.length,
    findings,
  };
}

const isMain =
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const repoRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
  const result = auditRepo(repoRoot);

  if (result.findings.length === 0) {
    console.log(
      `[OK] Auditoria de privacidade aprovada (${result.scannedFiles} arquivos verificados, 0 achados).`,
    );
    process.exit(0);
  }

  console.error(
    `[ERRO] Auditoria de privacidade encontrou ${result.findings.length} achado(s):`,
  );
  for (const f of result.findings) {
    const loc = f.line > 0 ? `${f.file}:${f.line}` : f.file;
    console.error(`  - ${loc} [${f.rule}] -> "${f.match}"`);
  }
  process.exit(1);
}
