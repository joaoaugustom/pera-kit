import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// Globals injetados pelo T3 Code WorkflowRuntime (sem importar "effect").
declare const Schema: {
  readonly String: unknown;
  readonly Number: unknown;
  readonly Boolean: unknown;
  readonly Struct: (fields: Record<string, unknown>) => unknown;
  readonly Array: (item: unknown) => unknown;
  readonly Literals: (values: ReadonlyArray<string>) => unknown;
  readonly optional: (schema: unknown) => unknown;
};

export const READONLY_GUARDRAILS = [
  "REGRAS ESTRITAS DE SOMENTE LEITURA (READ-ONLY):",
  "- NÃO edite, crie ou remova nenhum arquivo.",
  "- NÃO aplique correções nem modifique o estado do Git (`git add`, `commit`, `checkout`, `reset`, `push` são PROIBIDOS).",
  "- NÃO publique comentários, reviews ou mutações no GitHub ou em qualquer serviço externo.",
  "- NÃO delegue para outros subagentes.",
].join("\n");

export const REVIEW_RULES_P0_P1 = [
  "REGRAS DE REVISÃO INDEPENDENTE (P0/P1 + CONVERGÊNCIA CIRÚRGICA):",
  "- Foco exclusivo em P0/P1 (únicos que geram `CHANGES_REQUIRED`): bug lógico confirmado, Critério de Aceite não atendido, violação de Restrição aprovada, falha de segurança, exposição de secrets, risco de perda/corrupção de dados ou schema, regressão grave, ou adulteração/enfraquecimento/`skip` de testes congelados.",
  "- PROIBIDO bloquear ou reportar P2/P3 e nits: estilo, formatação, lint/typecheck já cobertos por CI, preferência subjetiva de nomenclatura ou refatorações opcionais.",
  "- Evidência antes de bloqueio: todo achado deve citar `file`, `line`, `severity` (`P0` | `P1`), `classification` (`confirmed` | `hypothesis`) e `impact` concreto. Hipóteses NUNCA bloqueiam aprovação (`verdict` só pode ser `CHANGES_REQUIRED` se existir ao menos 1 achado `confirmed`).",
  "- Convergência cirúrgica:",
  "  - RODADA 1: audita o diff completo contra os critérios P0/P1 acima.",
  "  - RODADAS 2+ (Checagem Cirúrgica): verifica EXCLUSIVAMENTE se os defeitos P0/P1 confirmados pendentes da rodada anterior foram corrigidos sem regressão óbvia — PROIBIDO caçar novos problemas ou reabrir decisões já aceitas.",
].join("\n");

export const TDD_IMMUTABILITY_LOCK = [
  "TRAVA DE IMUTABILIDADE DOS TESTES CONGELADOS (FASE 3A):",
  "- É PROIBIDO editar, remover, enfraquecer ou adicionar `skip` em qualquer arquivo de teste criado/congelado na Fase 3A.",
  "- ROTA DE FUGA OBRIGATÓRIA: se encontrar um erro legítimo em algum teste congelado (ex.: import, mock ou assinatura incorreta), PARE imediatamente sem tocar no arquivo de teste, defina `escapeHatchTriggered: true` e explique o problema em `escapeHatchReason` para autorização humana.",
].join("\n");

export const UI_VALIDATION_RULES = [
  "REGRAS DE VALIDAÇÃO DE INTERFACE / SAÍDA (SOMENTE LEITURA):",
  "- Valide os fluxos das User Stories e Critérios de Aceite com a validação de interface ou saída definida pelo projeto (ex.: navegador, app desktop, build de engine, inspeção de artefato gerado ou dry-run), em modo somente leitura.",
  "- NÃO edite código da aplicação durante a checagem.",
  "- Registre fluxos/artefatos verificados, erros observados e evidências coletadas (ex.: caminhos de screenshot, snapshots ou logs).",
].join("\n");

export function createReviewVerdictSchema() {
  const ReviewFindingSchema = Schema.Struct({
    severity: Schema.Literals(["P0", "P1"]),
    classification: Schema.Literals(["confirmed", "hypothesis"]),
    file: Schema.String,
    line: Schema.Number,
    impact: Schema.String,
    fixPlan: Schema.optional(Schema.String),
  });

  return Schema.Struct({
    verdict: Schema.Literals(["APPROVED", "CHANGES_REQUIRED"]),
    summary: Schema.String,
    confirmedCount: Schema.Number,
    findings: Schema.Array(ReviewFindingSchema),
    frozenTestsUntouched: Schema.optional(Schema.Boolean),
  });
}

export function createWorkspaceVerifySchema() {
  return Schema.Struct({
    insideWorkTree: Schema.Boolean,
    topLevel: Schema.String,
    branch: Schema.String,
    statusPorcelain: Schema.String,
  });
}

export function createCommitRedSchema() {
  return Schema.Struct({
    committed: Schema.Boolean,
    alreadyCommitted: Schema.Boolean,
    commitSha: Schema.String,
    message: Schema.String,
    stagedFiles: Schema.Array(Schema.String),
  });
}

export function createNotifyOrchestratorSchema() {
  return Schema.Struct({
    notified: Schema.Boolean,
    threadId: Schema.optional(Schema.String),
    skippedReason: Schema.optional(Schema.String),
    error: Schema.optional(Schema.String),
  });
}

export type ReviewFinding = {
  readonly severity: "P0" | "P1";
  readonly classification: "confirmed" | "hypothesis";
  readonly file: string;
  readonly line: number;
  readonly impact: string;
  readonly fixPlan?: string | undefined;
};

export type ReviewVerdict = {
  readonly verdict: "APPROVED" | "CHANGES_REQUIRED";
  readonly summary: string;
  readonly confirmedCount: number;
  readonly findings: ReadonlyArray<ReviewFinding>;
  readonly frozenTestsUntouched?: boolean | undefined;
};

export function hasConfirmedBlocker(
  verdict: ReviewVerdict,
  options?: { readonly requireFrozenTestsUntouched?: boolean },
): boolean {
  if (options?.requireFrozenTestsUntouched && verdict.frozenTestsUntouched === false) {
    return true;
  }
  return (
    verdict.verdict === "CHANGES_REQUIRED" &&
    verdict.findings.some((finding) => finding.classification === "confirmed")
  );
}

export function clampMaxReviewFixes(value?: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 3;
  }
  return Math.min(10, Math.max(1, Math.trunc(value)));
}

export type WorkspaceConfig =
  | { readonly type: "root"; readonly branch?: string }
  | { readonly type: "worktree"; readonly baseRef: string }
  | { readonly type: "existing_worktree"; readonly worktreePath: string; readonly branch?: string };

export function resolveInitialWorkspace(useWorktree: boolean, baseRef?: string): WorkspaceConfig {
  const cleanRef = baseRef?.trim();
  if (useWorktree) {
    return { type: "worktree", baseRef: cleanRef && cleanRef.length > 0 ? cleanRef : "main" };
  }
  return cleanRef && cleanRef.length > 0 ? { type: "root", branch: cleanRef } : { type: "root" };
}

export function resolveFollowupWorkspace(
  useWorktree: boolean,
  worktreePath?: string,
  branch?: string,
  baseRef?: string,
): WorkspaceConfig {
  if (useWorktree) {
    const cleanPath = worktreePath?.trim();
    if (!cleanPath) {
      throw new Error("useWorktree=true exige worktreePath válido para reutilizar o mesmo worktree.");
    }
    const cleanBranch = branch?.trim();
    return cleanBranch
      ? { type: "existing_worktree", worktreePath: cleanPath, branch: cleanBranch }
      : { type: "existing_worktree", worktreePath: cleanPath };
  }
  const cleanRef = baseRef?.trim();
  return cleanRef && cleanRef.length > 0 ? { type: "root", branch: cleanRef } : { type: "root" };
}

const ALLOWED_BRANCH_PREFIX_RE =
  /^(feat|feature|fix|docs|refactor|chore|test|hotfix)\/[a-z0-9][a-z0-9._-]*$/;
const TOOL_BRANCH_PREFIX_RE =
  /^(codex|t3|workflow|agent|claude|opencode|antigravity|cursor|orca)\//i;
const PROTECTED_BRANCHES = new Set(["main", "master", "staging", "develop", "production"]);

function inferBranchPrefix(title?: string): string {
  const clean = (title ?? "").trim().toLowerCase();
  const conventionalMatch = clean.match(
    /^(hotfix|fix|feat|feature|docs|refactor|chore|test)(?:\([^)]+\))?:/,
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

function slugifyBranchSegment(input: string, maxLength = 48): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/g, "");
}

function normalizeConventionalBranch(
  candidate: string | undefined,
  currentBranch: string,
  fallbackTitle?: string,
): string | null {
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

function branchExistsLocally(cwd: string, branchName: string): boolean {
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

export function verifyGitWorkspace(
  cwd: string,
  options?: {
    readonly desiredBranch?: string;
    readonly fallbackTitle?: string;
    readonly autoNormalizeBranch?: boolean;
  },
) {
  const cleanCwd = cwd.trim();
  if (!cleanCwd) {
    throw new Error("Caminho de workspace vazio para verifyGitWorkspace.");
  }
  const inside = execFileSync("git", ["rev-parse", "--is-inside-work-tree"], {
    cwd: cleanCwd,
    encoding: "utf8",
  }).trim();
  if (inside !== "true") {
    throw new Error(`Diretório não é um worktree Git válido: ${cleanCwd}`);
  }
  const topLevel = execFileSync("git", ["rev-parse", "--show-toplevel"], {
    cwd: cleanCwd,
    encoding: "utf8",
  }).trim();
  let branch = execFileSync("git", ["branch", "--show-current"], {
    cwd: cleanCwd,
    encoding: "utf8",
  }).trim();

  const shouldNormalize =
    Boolean(options?.desiredBranch?.trim()) || Boolean(options?.autoNormalizeBranch);
  if (shouldNormalize && branch && !PROTECTED_BRANCHES.has(branch)) {
    const target = normalizeConventionalBranch(
      options?.desiredBranch,
      branch,
      options?.fallbackTitle,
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
        try {
          execFileSync("git", ["branch", "-m", finalTarget], {
            cwd: topLevel,
            encoding: "utf8",
          });
          branch = finalTarget;
        } catch {
          // Mantém a branch atual se o rename falhar por algum lock externo.
        }
      }
    }
  }

  const statusPorcelain = execFileSync("git", ["status", "--porcelain"], {
    cwd: cleanCwd,
    encoding: "utf8",
  }).trim();

  return {
    insideWorkTree: true,
    topLevel,
    branch,
    statusPorcelain,
  };
}

export function commitFrozenRedTests(
  cwd: string,
  issueNumber: string | number,
  testFiles: ReadonlyArray<string>,
) {
  const cleanCwd = cwd.trim();
  const normalizedIssue = String(issueNumber).trim().replace(/^#/, "");
  if (!normalizedIssue) {
    throw new Error("Número da Issue inválido para commitFrozenRedTests.");
  }
  const commitMessage = `test: add red tests for #${normalizedIssue}`;

  const uniqueFiles = Array.from(
    new Set(testFiles.map((file) => file.trim()).filter((file) => file.length > 0)),
  );

  let lastSubject = "";
  let headSha = "";
  try {
    lastSubject = execFileSync("git", ["log", "-1", "--pretty=%s"], {
      cwd: cleanCwd,
      encoding: "utf8",
    }).trim();
    headSha = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: cleanCwd,
      encoding: "utf8",
    }).trim();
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
        stagedFiles: [] as Array<string>,
      };
    }
    throw new Error("Nenhum arquivo de teste informado para commit de congelamento da Fase 3A.");
  }

  execFileSync("git", ["add", "--", ...uniqueFiles], {
    cwd: cleanCwd,
    encoding: "utf8",
  });

  const stagedRaw = execFileSync(
    "git",
    ["diff", "--cached", "--name-only", "--", ...uniqueFiles],
    {
      cwd: cleanCwd,
      encoding: "utf8",
    },
  ).trim();
  const stagedFiles = stagedRaw
    ? stagedRaw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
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
      `Nenhuma alteração pendente nos arquivos de teste informados para congelamento (${uniqueFiles.join(", ")}).`,
    );
  }

  execFileSync("git", ["commit", "-m", commitMessage, "--only", "--", ...uniqueFiles], {
    cwd: cleanCwd,
    encoding: "utf8",
  });

  const commitSha = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: cleanCwd,
    encoding: "utf8",
  }).trim();

  return {
    committed: true,
    alreadyCommitted: false,
    commitSha,
    message: commitMessage,
    stagedFiles,
  };
}

function resolveT3Binary(): string {
  const candidates =
    process.platform === "win32"
      ? [
          join(homedir(), ".t3", "bin", "t3.exe"),
          join(homedir(), ".t3", "bin", "t3.cmd"),
          ...(process.env.LOCALAPPDATA
            ? [
                join(process.env.LOCALAPPDATA, "Programs", "t3", "t3.exe"),
                join(process.env.LOCALAPPDATA, "t3", "bin", "t3.exe"),
              ]
            : []),
          join(homedir(), ".local", "bin", "t3.exe"),
        ]
      : [
          join(homedir(), ".local", "bin", "t3"),
          join(homedir(), ".t3", "bin", "t3"),
          "/opt/homebrew/bin/t3",
          "/usr/local/bin/t3",
        ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return "t3";
}

export function notifyOrchestratorThread(
  threadId: string | undefined,
  message: string,
): Promise<{
  readonly notified: boolean;
  readonly threadId?: string;
  readonly skippedReason?: string;
  readonly error?: string;
}> {
  const cleanThreadId = threadId?.trim();
  if (!cleanThreadId) {
    return Promise.resolve({
      notified: false,
      skippedReason: "notifyThreadId não informado no payload.",
    });
  }

  return new Promise((resolve) => {
    const t3Bin = resolveT3Binary();
    let stderr = "";
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const finish = (result: {
      readonly notified: boolean;
      readonly threadId?: string;
      readonly skippedReason?: string;
      readonly error?: string;
    }) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(result);
    };

    const isWin = process.platform === "win32";
    const needsCmdWrapper = isWin && !/\.exe$/i.test(t3Bin);

    if (needsCmdWrapper && /[&|<>^%!"\r\n]/.test(cleanThreadId)) {
      finish({
        notified: false,
        threadId: cleanThreadId,
        error: "notifyThreadId contém caracteres inválidos para execução via cmd.exe.",
      });
      return;
    }

    const child = needsCmdWrapper
      ? spawn(
          process.env.ComSpec || "cmd.exe",
          [
            "/d",
            "/s",
            "/c",
            `""${t3Bin.replace(/"/g, '""')}" thread send "${cleanThreadId}" -"`,
          ],
          {
            stdio: ["pipe", "ignore", "pipe"],
            windowsVerbatimArguments: true,
          },
        )
      : spawn(t3Bin, ["thread", "send", cleanThreadId, "-"], {
          stdio: ["pipe", "ignore", "pipe"],
        });

    timer = setTimeout(() => {
      child.kill("SIGTERM");
      finish({
        notified: false,
        threadId: cleanThreadId,
        error: "Timeout (15s) ao executar t3 thread send.",
      });
    }, 15_000);

    child.stderr?.on("data", (chunk: Buffer | string) => {
      stderr += chunk.toString();
    });

    child.on("error", (err) => {
      finish({
        notified: false,
        threadId: cleanThreadId,
        error: err.message,
      });
    });

    child.on("close", (code) => {
      if (code === 0) {
        finish({
          notified: true,
          threadId: cleanThreadId,
        });
      } else {
        finish({
          notified: false,
          threadId: cleanThreadId,
          error: stderr.trim() || `t3 thread send saiu com código ${code ?? "null"}.`,
        });
      }
    });

    child.stdin?.end(message, "utf8");
  });
}
