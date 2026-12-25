#!/usr/bin/env node
// Guardrails determinísticos de Git para o fluxo PERA no Orca
// (portados de ~/.t3/workflows/lib/prompts.ts sem dependências externas).

import { execFileSync } from "node:child_process";

const ALLOWED_BRANCH_PREFIX_RE =
  /^(feat|feature|fix|docs|refactor|chore|test|hotfix)\/[a-z0-9][a-z0-9._-]*$/;
const TOOL_BRANCH_PREFIX_RE =
  /^(codex|t3|workflow|agent|claude|opencode|antigravity|cursor|orca)\//i;
const PROTECTED_BRANCHES = new Set(["main", "master", "staging", "develop", "production"]);

function git(cwd, args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function inferBranchPrefix(title) {
  const clean = (title ?? "").trim().toLowerCase();
  const conventionalMatch = clean.match(
    /^(?:n\d+-\d+\s+(?:tdd|sdd)\s+#\d+:\s*)?(hotfix|fix|feat|feature|docs|refactor|chore|test)(?:\([^)]+\))?:/,
  );
  if (conventionalMatch?.[1]) {
    return conventionalMatch[1] === "feature" ? "feat" : conventionalMatch[1];
  }
  if (/\bhotfix\b/.test(clean)) return "hotfix";
  if (/\b(fix|bug|erro|corrig|falha|regress)/.test(clean)) return "fix";
  if (/\b(docs?|documenta|readme|guia)\b/.test(clean)) return "docs";
  if (/\b(refactor|refator)\b/.test(clean)) return "refactor";
  if (/\b(test|tdd)\b/.test(clean)) return "test";
  if (/\b(chore|deps|ci|workflow|config)\b/.test(clean)) return "chore";
  return "feat";
}

function slugifyBranchSegment(input, maxLength = 48) {
  return String(input ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/g, "");
}

function normalizeConventionalBranch(candidate, currentBranch, fallbackTitle) {
  const prefix = inferBranchPrefix(fallbackTitle);

  if (candidate && candidate.trim().length > 0) {
    const trimmed = candidate.trim().replace(/^refs\/heads\//, "");
    const slashIdx = trimmed.indexOf("/");
    if (slashIdx > 0) {
      const rawPrefix = trimmed.slice(0, slashIdx).toLowerCase();
      const rawSlug = slugifyBranchSegment(trimmed.slice(slashIdx + 1));
      if (
        rawSlug &&
        ["feat", "feature", "fix", "docs", "refactor", "chore", "test", "hotfix"].includes(rawPrefix)
      ) {
        return `${rawPrefix}/${rawSlug}`;
      }
      const slug = slugifyBranchSegment(trimmed.replace(TOOL_BRANCH_PREFIX_RE, ""));
      return slug ? `${prefix}/${slug}` : null;
    }
    const slug = slugifyBranchSegment(trimmed);
    return slug ? `${prefix}/${slug}` : null;
  }

  if (ALLOWED_BRANCH_PREFIX_RE.test(currentBranch)) {
    return currentBranch;
  }

  const stripped = currentBranch.replace(TOOL_BRANCH_PREFIX_RE, "");
  const looksOpaque = /^[0-9a-f-]{8,}$/i.test(stripped) || /^worktree[-_]/i.test(stripped);
  const titleWithoutType = (fallbackTitle ?? "")
    .replace(/^(hotfix|fix|feat|feature|docs|refactor|chore|test)(\([^)]+\))?:\s*/i, "")
    .trim();
  const slug = looksOpaque
    ? slugifyBranchSegment(titleWithoutType || stripped)
    : slugifyBranchSegment(stripped || titleWithoutType);

  return slug ? `${prefix}/${slug}` : null;
}

function branchExistsLocally(cwd, branchName) {
  try {
    execFileSync("git", ["show-ref", "--verify", "--quiet", `refs/heads/${branchName}`], {
      cwd,
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
}

function verifyWorkspace(cwd, options) {
  const cleanCwd = (cwd ?? "").trim();
  if (!cleanCwd) {
    throw new Error("Caminho de workspace vazio para verify-workspace.");
  }
  const inside = git(cleanCwd, ["rev-parse", "--is-inside-work-tree"]);
  if (inside !== "true") {
    throw new Error(`Diretório não é um worktree Git válido: ${cleanCwd}`);
  }
  const topLevel = git(cleanCwd, ["rev-parse", "--show-toplevel"]);
  let branch = git(cleanCwd, ["branch", "--show-current"]);
  let renamedFrom = null;

  const isProtected = PROTECTED_BRANCHES.has(branch);
  const shouldNormalize =
    Boolean(options.desiredBranch?.trim()) || Boolean(options.autoNormalize);

  if (shouldNormalize && branch && !isProtected) {
    const target = normalizeConventionalBranch(
      options.desiredBranch,
      branch,
      options.fallbackTitle,
    );
    if (target && target !== branch && ALLOWED_BRANCH_PREFIX_RE.test(target)) {
      let finalTarget = target;
      if (branchExistsLocally(topLevel, finalTarget)) {
        for (let suffix = 2; suffix <= 9; suffix += 1) {
          const alt = `${target}-${suffix}`;
          if (!branchExistsLocally(topLevel, alt)) {
            finalTarget = alt;
            break;
          }
        }
      }
      if (!branchExistsLocally(topLevel, finalTarget)) {
        git(topLevel, ["branch", "-m", finalTarget]);
        renamedFrom = branch;
        branch = finalTarget;
      }
    }
  }

  const headSha = git(topLevel, ["rev-parse", "HEAD"]);
  const statusPorcelain = git(cleanCwd, ["status", "--porcelain"]);

  return {
    insideWorkTree: true,
    topLevel,
    branch,
    renamedFrom,
    isProtectedBranch: PROTECTED_BRANCHES.has(branch),
    headSha,
    statusPorcelain,
  };
}

function freezeRed(cwd, issueNumber, testFiles) {
  const cleanCwd = (cwd ?? "").trim();
  const normalizedIssue = String(issueNumber ?? "").trim().replace(/^#/, "");
  if (!cleanCwd || !normalizedIssue) {
    throw new Error("Informe <cwd> e <issueNumber> válidos para freeze-red.");
  }
  const branch = git(cleanCwd, ["branch", "--show-current"]);
  if (PROTECTED_BRANCHES.has(branch)) {
    throw new Error(`Recusado: proibido commitar testes Red na branch protegida "${branch}".`);
  }

  const commitMessage = `test: add red tests for #${normalizedIssue}`;
  const uniqueFiles = Array.from(
    new Set(testFiles.map((f) => f.trim()).filter(Boolean)),
  );

  let lastSubject = "";
  let headSha = "";
  try {
    lastSubject = git(cleanCwd, ["log", "-1", "--pretty=%s"]);
    headSha = git(cleanCwd, ["rev-parse", "HEAD"]);
  } catch {
    lastSubject = "";
    headSha = "";
  }

  if (uniqueFiles.length === 0) {
    if (lastSubject === commitMessage && headSha) {
      return {
        committed: false,
        alreadyCommitted: true,
        commitSha: headSha,
        message: commitMessage,
        stagedFiles: [],
      };
    }
    throw new Error("Nenhum arquivo de teste informado para freeze-red.");
  }

  git(cleanCwd, ["add", "--", ...uniqueFiles]);
  const stagedRaw = git(cleanCwd, ["diff", "--cached", "--name-only", "--", ...uniqueFiles]);
  const stagedFiles = stagedRaw
    ? stagedRaw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    : [];

  if (stagedFiles.length === 0) {
    if (lastSubject === commitMessage && headSha) {
      return {
        committed: false,
        alreadyCommitted: true,
        commitSha: headSha,
        message: commitMessage,
        stagedFiles: [],
      };
    }
    throw new Error(
      `Nenhuma alteração pendente nos arquivos de teste informados (${uniqueFiles.join(", ")}).`,
    );
  }

  git(cleanCwd, ["commit", "-m", commitMessage, "--only", "--", ...uniqueFiles]);
  const commitSha = git(cleanCwd, ["rev-parse", "HEAD"]);

  return {
    committed: true,
    alreadyCommitted: false,
    commitSha,
    message: commitMessage,
    stagedFiles,
  };
}

function checkFrozen(cwd, frozenSha, testFiles) {
  const cleanCwd = (cwd ?? "").trim();
  const cleanSha = (frozenSha ?? "").trim();
  const uniqueFiles = Array.from(
    new Set(testFiles.map((f) => f.trim()).filter(Boolean)),
  );
  if (!cleanCwd || !cleanSha || uniqueFiles.length === 0) {
    throw new Error("Uso: check-frozen <cwd> <frozenSha> <file1> [file2 ...]");
  }

  const diffNamesRaw = git(cleanCwd, ["diff", "--name-only", cleanSha, "--", ...uniqueFiles]);
  const diffFiles = diffNamesRaw
    ? diffNamesRaw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    : [];

  const diffStat = diffFiles.length > 0
    ? git(cleanCwd, ["diff", "--stat", cleanSha, "--", ...uniqueFiles])
    : "";

  return {
    frozenSha: cleanSha,
    checkedFiles: uniqueFiles,
    frozenTestsUntouched: diffFiles.length === 0,
    modifiedFiles: diffFiles,
    diffStat,
  };
}

function usage() {
  console.error(
    [
      "Uso:",
      "  pera-git-guard.mjs verify-workspace <cwd> [--branch <name>] [--title <title>] [--auto-normalize]",
      "  pera-git-guard.mjs freeze-red <cwd> <issueNumber> <file1> [file2 ...]",
      "  pera-git-guard.mjs check-frozen <cwd> <frozenSha> <file1> [file2 ...]",
    ].join("\n"),
  );
  process.exit(1);
}

const args = process.argv.slice(2);
const cmd = args[0];

if (!cmd || cmd === "--help" || cmd === "-h") {
  usage();
}

try {
  if (cmd === "verify-workspace") {
    const cwd = args[1];
    let desiredBranch;
    let fallbackTitle;
    let autoNormalize = false;
    for (let i = 2; i < args.length; i += 1) {
      if (args[i] === "--branch") {
        desiredBranch = args[i + 1];
        i += 1;
      } else if (args[i] === "--title") {
        fallbackTitle = args[i + 1];
        i += 1;
      } else if (args[i] === "--auto-normalize") {
        autoNormalize = true;
      }
    }
    const res = verifyWorkspace(cwd, { desiredBranch, fallbackTitle, autoNormalize });
    console.log(JSON.stringify(res, null, 2));
    process.exit(0);
  }

  if (cmd === "freeze-red") {
    const cwd = args[1];
    const issueNumber = args[2];
    const files = args.slice(3);
    const res = freezeRed(cwd, issueNumber, files);
    console.log(JSON.stringify(res, null, 2));
    process.exit(0);
  }

  if (cmd === "check-frozen") {
    const cwd = args[1];
    const frozenSha = args[2];
    const files = args.slice(3);
    const res = checkFrozen(cwd, frozenSha, files);
    console.log(JSON.stringify(res, null, 2));
    process.exit(res.frozenTestsUntouched ? 0 : 2);
  }

  usage();
} catch (error) {
  console.error(JSON.stringify({ ok: false, error: error.message }));
  process.exit(1);
}
