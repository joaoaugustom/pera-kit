import {
  DEFAULT_RUNTIME_MODE,
  PROFILES,
  selectImplementer,
  selectImplementerRuntimeMode,
  selectReviewer,
} from "./lib/models.ts";
import {
  READONLY_GUARDRAILS,
  REVIEW_RULES_P0_P1,
  UI_VALIDATION_RULES,
  createNotifyOrchestratorSchema,
  createReviewVerdictSchema,
  createWorkspaceVerifySchema,
  clampMaxReviewFixes,
  hasConfirmedBlocker,
  notifyOrchestratorThread,
  resolveFollowupWorkspace,
  resolveInitialWorkspace,
  verifyGitWorkspace,
} from "./lib/prompts.ts";

const { workflow, step, agent, ask, stop, title, subject, issues, IssueDetail } = T3;

const Nivel3Fase3SemTddPayload = Schema.Struct({
  project: Schema.String,
  issueUrl: Schema.String,
  useWorktree: Schema.optional(Schema.Boolean),
  baseRef: Schema.optional(Schema.String),
  branchName: Schema.optional(Schema.String),
  tier: Schema.optional(Schema.Literals(["simple", "general", "critical"])),
  critical: Schema.optional(Schema.Boolean),
  block: Schema.optional(Schema.String),
  hasUi: Schema.optional(Schema.Boolean),
  maxReviewFixes: Schema.optional(Schema.Number),
  autoApproveDelivery: Schema.optional(Schema.Boolean),
  notifyThreadId: Schema.optional(Schema.String),
});

const ImplSemTddSchema = Schema.Struct({
  worktreePath: Schema.String,
  branch: Schema.String,
  filesChanged: Schema.Array(Schema.String),
  commandsRun: Schema.Array(Schema.String),
  summary: Schema.String,
  acceptanceCriteriaStatus: Schema.Array(
    Schema.Struct({
      criterion: Schema.String,
      status: Schema.Literals(["Atendido", "Pendente"]),
      evidence: Schema.String,
    }),
  ),
});

const UiValidationSchema = Schema.Struct({
  passed: Schema.Boolean,
  routesChecked: Schema.Array(Schema.String),
  evidence: Schema.String,
  issuesFound: Schema.Array(Schema.String),
});

const ReviewVerdictSchema = createReviewVerdictSchema();
const WorkspaceVerifySchema = createWorkspaceVerifySchema();
const NotifyOrchestratorSchema = createNotifyOrchestratorSchema();

function formatIssueComments(
  comments: ReadonlyArray<{ readonly author: { readonly login?: string } | null; readonly body: string }>,
): string {
  if (comments.length === 0) return "(sem comentários na Issue)";
  return comments
    .map((c, idx) => `--- Comentário ${idx + 1} (${c.author?.login ?? "autor"}) ---\n${c.body}`)
    .join("\n\n");
}

workflow(
  "nivel-3-fase-3-sem-tdd",
  {
    version: 2,
    payload: Nivel3Fase3SemTddPayload,
    asks: {
      review_limit: "Limite de ciclos de revisão atingido",
      delivery: "Aprovar entrega final (Fase 3 sem TDD)?",
    },
  },
  Effect.fn(function* (payload) {
    const useWorktree = payload.useWorktree ?? true;
    const baseRef = payload.baseRef?.trim() || "main";
    const tier = payload.tier ?? "general";
    const critical = payload.critical ?? false;
    const hasUi = payload.hasUi ?? false;
    const autoApproveDelivery = payload.autoApproveDelivery ?? true;
    const implementerModel = selectImplementer(tier);
    const implementerRuntimeMode = selectImplementerRuntimeMode(implementerModel);
    const blockDirective = payload.block?.trim()
      ? `Execute APENAS o Bloco ${payload.block.trim()} do Plano Técnico.`
      : "Execute a Issue completa conforme o Plano Técnico aprovado.";

    yield* subject(payload.issueUrl);

    const issue = yield* step(
      "read-issue",
      {
        returns: IssueDetail,
        retry: { times: 2, schedule: Schedule.exponential("2 seconds") },
      },
      issues.read({ project: payload.project, url: payload.issueUrl }),
    );

    yield* title(`N3-3 SDD ${issue.displayKey}: ${issue.title.slice(0, 100)}`);

    const commentsText = formatIssueComments(issue.comments);
    const initialWorkspace = resolveInitialWorkspace(
      useWorktree,
      useWorktree ? baseRef : payload.baseRef,
    );

    const impl = yield* agent("implement", {
      project: payload.project,
      model: implementerModel,
      workspace: initialWorkspace,
      runtimeMode: implementerRuntimeMode,
      issue: { project: payload.project, url: payload.issueUrl },
      timeout: "1 hour",
      brief: [
        `ETAPA 3 — Execução SEM TDD (UI, Layout, Config, Infra) do registro do tracker do projeto ${issue.displayKey} (GitHub Issue, Linear ou Markdown local em docs/pera/).`,
        blockDirective,
        "",
        `MINI-PRD (CORPO):\n${issue.body}`,
        "",
        `COMENTÁRIOS / PLANO TÉCNICO:\n${commentsText}`,
        "",
        "INSTRUÇÕES ESTRITAS:",
        "1. Leia o AGENTS.md (e CONTRIBUTING.md, se existir) do repositório para descobrir comandos reais de validação, branch base e regras do projeto; confirme branch atual (não trabalhe na branch protegida/base), HEAD e `git status`.",
        "2. Implementação enxuta: implemente APENAS o aprovado no Plano Técnico respeitando todas as Restrições. NÃO crie testes unitários desnecessários para UI, layout ou configuração.",
        "3. Dry Run / Oráculo (se aplicável): para banco, script ou migração, rode primeiro em modo simulado/local sem efeito destrutivo.",
        "4. Validação orientada ao SDD: rode as validações reais definidas pelo projeto (ex.: testes, lint, typecheck, build, `pytest`, dry-run ou checagem de saída, incluindo a suíte existente para zero regressões).",
        "5. Retorne `worktreePath` (`git rev-parse --show-toplevel`), `branch` (`git branch --show-current`), `filesChanged`, `commandsRun`, `acceptanceCriteriaStatus` e `summary`.",
      ].join("\n"),
      returns: ImplSemTddSchema,
    });

    const verified = yield* step(
      "verify-workspace",
      { returns: WorkspaceVerifySchema },
      Effect.sync(() =>
        verifyGitWorkspace(impl.value.worktreePath, {
          desiredBranch: payload.branchName,
          fallbackTitle: issue.title,
          autoNormalizeBranch: useWorktree,
        }),
      ),
    );

    const sharedWorkspace = resolveFollowupWorkspace(
      useWorktree,
      verified.topLevel,
      verified.branch,
      payload.baseRef,
    );

    let uiResult: {
      readonly passed: boolean;
      readonly routesChecked: ReadonlyArray<string>;
      readonly evidence: string;
    } | null = null;
    if (hasUi) {
      const uiCheck = yield* agent("ui-validation", {
        project: payload.project,
        model: PROFILES.readonlyComputerUse,
        workspace: sharedWorkspace,
        runtimeMode: DEFAULT_RUNTIME_MODE,
        timeout: "30 minutes",
        brief: [
          READONLY_GUARDRAILS,
          UI_VALIDATION_RULES,
          "",
          `ISSUE: ${issue.displayKey} — ${issue.title}`,
          `USER STORIES / CRITÉRIOS DE ACEITE:\n${issue.body}`,
          `RESUMO DA IMPLEMENTAÇÃO:\n${impl.value.summary}`,
        ].join("\n"),
        returns: UiValidationSchema,
      });
      uiResult = {
        passed: uiCheck.value.passed,
        routesChecked: uiCheck.value.routesChecked,
        evidence: uiCheck.value.evidence,
      };
    }

    const review1 = yield* agent("review-1", {
      project: payload.project,
      model: selectReviewer(critical),
      workspace: sharedWorkspace,
      runtimeMode: DEFAULT_RUNTIME_MODE,
      timeout: "30 minutes",
      brief: [
        `Atue como Revisor Técnico Independente da Issue ${issue.displayKey} (Sem TDD) — RODADA 1 (Completa).`,
        READONLY_GUARDRAILS,
        REVIEW_RULES_P0_P1,
        "IMPORTANTE: NÃO poste nada no GitHub.",
        "",
        blockDirective,
        `MINI-PRD:\n${issue.body}`,
        `PLANO TÉCNICO:\n${commentsText}`,
        `COMANDOS EXECUTADOS: ${impl.value.commandsRun.join("; ")}`,
        "Inspecione `git status` e `git diff` no workspace atual e o AGENTS.md do repositório.",
      ].join("\n"),
      returns: ReviewVerdictSchema,
    });

    let budget = clampMaxReviewFixes(payload.maxReviewFixes);
    let fixRound = 0;
    let limitCycle = 0;
    let currentVerdict = review1.value;
    let fixSummary: string | null = null;

    while (hasConfirmedBlocker(currentVerdict)) {
      const confirmedFindings = currentVerdict.findings.filter(
        (f) => f.classification === "confirmed",
      );

      if (fixRound >= budget) {
        limitCycle += 1;
        const decision = yield* ask(`review-limit-${limitCycle}`, {
          kind: "review_limit",
          title: `Fase 3 Sem TDD (${issue.displayKey}) — Limite de ${budget} correção(ões) atingido após Rodada ${fixRound + 1}. Como prosseguir?`,
          choices: [
            {
              value: "retry-one-more",
              description: "Autorizar +1 ciclo de correção e checagem cirúrgica.",
            },
            {
              value: "escalate-orchestrator",
              description:
                "Enviar relatório ao orquestrador para analisar o cenário (elevar tier/modelo ou ajustar o plano).",
            },
            {
              value: "proceed-anyway",
              description: "Prosseguir para aprovação de entrega mesmo com os achados pendentes.",
            },
            {
              value: "abort",
              description: "Abortar execução.",
              requireReason: true,
            },
          ],
          links: [{ label: issue.displayKey, url: issue.url }],
          data: {
            round: fixRound + 1,
            findings: confirmedFindings,
          },
        });
        if (Option.isNone(decision) || decision.value.choice === "abort") {
          return yield* stop(
            Option.isSome(decision) && decision.value.reason
              ? `Revisão Fase 3 Sem TDD abortada no limite de ciclos: ${decision.value.reason}`
              : "Revisão Fase 3 Sem TDD abortada ao atingir o limite de ciclos.",
          );
        }
        if (decision.value.choice === "escalate-orchestrator") {
          const escalationReport = [
            "[WORKFLOW ESCALATION — nivel-3-fase-3-sem-tdd]",
            `Issue: ${issue.displayKey} (${issue.url})${payload.block?.trim() ? ` | Bloco: ${payload.block.trim()}` : ""}`,
            `Workspace: ${verified.topLevel} (branch: ${verified.branch})`,
            `Configuração atual: tier=${tier}, critical=${critical}, hasUi=${hasUi}, correções executadas=${fixRound}`,
            "",
            "O workflow atingiu o limite de correções com achados P0/P1 confirmados pendentes:",
            JSON.stringify(confirmedFindings, null, 2),
            "",
            "AÇÃO ESPERADA DO ORQUESTRADOR:",
            "Analise os achados em modo somente leitura e proponha ao usuário o próximo passo (ex.: elevar `tier` para `critical` / `critical: true`, ajustar o plano técnico ou dividir o bloco).",
          ].join("\n");

          const notify = yield* step(
            `notify-orchestrator-escalation-${limitCycle}`,
            { returns: NotifyOrchestratorSchema },
            Effect.promise(() => notifyOrchestratorThread(payload.notifyThreadId, escalationReport)),
          );
          return yield* stop(
            notify.notified
              ? `Relatório de limite de ciclos (${fixRound}x) enviado ao orquestrador (${notify.threadId}).`
              : `Escalado para o orquestrador após ${fixRound}x correções (notificação não enviada: ${notify.error ?? notify.skippedReason}).`,
          );
        }
        if (decision.value.choice === "proceed-anyway") {
          break;
        }
        if (decision.value.choice === "retry-one-more") {
          budget += 1;
        }
      }

      fixRound += 1;
      const fix = yield* agent(`fix-${fixRound}`, {
        project: payload.project,
        model: implementerModel,
        workspace: sharedWorkspace,
        runtimeMode: implementerRuntimeMode,
        timeout: "45 minutes",
        brief: [
          `Corrija APENAS os achados P0/P1 confirmados na Rodada ${fixRound}.`,
          `ACHADOS CONFIRMADOS PENDENTES (RODADA ${fixRound}):\n${JSON.stringify(confirmedFindings, null, 2)}`,
          "Revalide as validações reais definidas pelo projeto (`AGENTS.md`, manifestos ou scripts locais).",
        ].join("\n"),
        returns: ImplSemTddSchema,
      });
      fixSummary = fix.value.summary;

      const nextReview = yield* agent(`review-${fixRound + 1}`, {
        project: payload.project,
        model: selectReviewer(critical),
        workspace: sharedWorkspace,
        runtimeMode: DEFAULT_RUNTIME_MODE,
        timeout: "30 minutes",
        brief: [
          `Atue como Revisor Técnico Independente da Issue ${issue.displayKey} (Sem TDD) — RODADA ${fixRound + 1} (Checagem Cirúrgica).`,
          READONLY_GUARDRAILS,
          REVIEW_RULES_P0_P1,
          "IMPORTANTE: NÃO poste nada no GitHub.",
          `ACHADOS CONFIRMADOS PENDENTES DA RODADA ${fixRound}:\n${JSON.stringify(confirmedFindings, null, 2)}`,
          `Verifique EXCLUSIVAMENTE se os defeitos P0/P1 confirmados pendentes da Rodada ${fixRound} foram corrigidos sem regressão óbvia.`,
        ].join("\n"),
        returns: ReviewVerdictSchema,
      });
      currentVerdict = nextReview.value;
    }

    const finalVerdict = currentVerdict;
    const canAutoApproveDelivery =
      autoApproveDelivery &&
      finalVerdict.verdict === "APPROVED" &&
      !hasConfirmedBlocker(finalVerdict) &&
      (!hasUi || uiResult?.passed === true);

    let approvalMode: "auto-approved" | "manual-approved" = "auto-approved";
    if (!canAutoApproveDelivery) {
      const delivery = yield* ask("approve-delivery", {
        kind: "delivery",
        title: `Fase 3 Sem TDD (${issue.displayKey}) concluída — Veredito: ${finalVerdict.verdict}. Aprovar entrega?`,
        choices: [
          { value: "approve", description: "Aprovar entrega para commit/PR manual." },
          { value: "reject", description: "Rejeitar entrega.", requireReason: true },
        ],
        links: [{ label: issue.displayKey, url: issue.url }],
        data: {
          worktreePath: verified.topLevel,
          branch: verified.branch,
          filesChanged: impl.value.filesChanged,
          commandsRun: impl.value.commandsRun,
          acceptanceCriteriaStatus: impl.value.acceptanceCriteriaStatus,
          uiResult,
          fixSummary,
          finalVerdict,
        },
      });

      if (Option.isNone(delivery) || delivery.value.choice !== "approve") {
        return yield* stop("Entrega Fase 3 Sem TDD não aprovada.");
      }
      approvalMode = "manual-approved";
    }

    if (payload.notifyThreadId?.trim()) {
      const completionReport = [
        "[WORKFLOW COMPLETED — nivel-3-fase-3-sem-tdd]",
        `Issue: ${issue.displayKey} (${issue.url})${payload.block?.trim() ? ` | Bloco: ${payload.block.trim()}` : ""}`,
        `Status: ${approvalMode} | Veredito: ${finalVerdict.verdict} | Correções usadas: ${fixRound}`,
        `Workspace: ${verified.topLevel} | Branch: ${verified.branch}`,
        `Arquivos alterados: ${impl.value.filesChanged.join(", ") || "(nenhum listado)"}`,
        `Comandos: ${impl.value.commandsRun.join("; ") || "(nenhum listado)"}`,
        uiResult ? `UI Check: passed=${uiResult.passed} — ${uiResult.evidence}` : "",
        "",
        "AÇÃO ESPERADA DO ORQUESTRADOR:",
        "O workflow concluiu com sucesso. Continue o fluxo (dispare o próximo bloco SEQUENTIAL desbloqueado, consolide blocos PARALLEL ou apresente o resumo final para commit/PR).",
      ]
        .filter(Boolean)
        .join("\n");

      yield* step(
        "notify-orchestrator-complete",
        { returns: NotifyOrchestratorSchema },
        Effect.promise(() => notifyOrchestratorThread(payload.notifyThreadId, completionReport)),
      );
    }

    return {
      status: approvalMode,
      issue: issue.displayKey,
      worktreePath: verified.topLevel,
      branch: verified.branch,
      verdict: finalVerdict.verdict,
      fixRoundsUsed: fixRound,
    };
  }),
);
