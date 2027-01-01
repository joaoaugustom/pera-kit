import {
  DEFAULT_RUNTIME_MODE,
  PROFILES,
  selectImplementer,
  selectImplementerRuntimeMode,
  selectOrchestrator,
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

const { workflow, step, agent, ask, stop, title } = T3;

const Nivel2Payload = Schema.Struct({
  project: Schema.String,
  task: Schema.String,
  useWorktree: Schema.optional(Schema.Boolean),
  baseRef: Schema.optional(Schema.String),
  branchName: Schema.optional(Schema.String),
  tier: Schema.optional(Schema.Literals(["simple", "general", "critical"])),
  critical: Schema.optional(Schema.Boolean),
  hasUi: Schema.optional(Schema.Boolean),
  maxReviewFixes: Schema.optional(Schema.Number),
  autoApproveDelivery: Schema.optional(Schema.Boolean),
  notifyThreadId: Schema.optional(Schema.String),
});

const PlanSchema = Schema.Struct({
  escalateToLevel3: Schema.Boolean,
  escalationReason: Schema.optional(Schema.String),
  openQuestions: Schema.Array(Schema.String),
  summaryPlan: Schema.String,
  filesToTouch: Schema.Array(Schema.String),
  verificationChecks: Schema.Array(Schema.String),
  worktreePath: Schema.String,
  branch: Schema.String,
});

const ImplSchema = Schema.Struct({
  summary: Schema.String,
  filesChanged: Schema.Array(Schema.String),
  checksRun: Schema.Array(Schema.String),
  worktreePath: Schema.String,
  branch: Schema.String,
});

const UiCheckSchema = Schema.Struct({
  passed: Schema.Boolean,
  routesChecked: Schema.Array(Schema.String),
  evidence: Schema.String,
  issuesFound: Schema.Array(Schema.String),
});

const ReviewVerdictSchema = createReviewVerdictSchema();
const WorkspaceVerifySchema = createWorkspaceVerifySchema();
const NotifyOrchestratorSchema = createNotifyOrchestratorSchema();

workflow(
  "nivel-2",
  {
    version: 2,
    payload: Nivel2Payload,
    asks: {
      escalation: "Subir tarefa para Nível 3?",
      plan: "Aprovar plano curto (Nível 2)?",
      review_limit: "Limite de ciclos de revisão atingido",
      delivery: "Aprovar entrega final (Nível 2)?",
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

    yield* title(`N2: ${payload.task.slice(0, 120)}`);

    const initialWorkspace = resolveInitialWorkspace(
      useWorktree,
      useWorktree ? baseRef : payload.baseRef,
    );

    const plan = yield* agent("plan", {
      project: payload.project,
      model: selectOrchestrator(critical ? "general" : "simple"),
      workspace: initialWorkspace,
      runtimeMode: DEFAULT_RUNTIME_MODE,
      interactionMode: "plan",
      timeout: "30 minutes",
      brief: [
        "Você está operando em modo de planejamento (`/plan`) para executar o planejamento curto de Nível 2 (sem registro formal no tracker do projeto) e gerar o plano técnico curto antes da implementação.",
        READONLY_GUARDRAILS,
        "",
        `DEMANDA: ${payload.task}`,
        "",
        "INSTRUÇÕES:",
        "1. Leia o AGENTS.md (e CONTRIBUTING.md, se existir) do repositório para descobrir comandos reais de validação, branch base e regras do projeto; leia apenas os arquivos relevantes para confirmar estrutura e contratos.",
        "2. Confirme via `git rev-parse --show-toplevel` e `git branch --show-current` os valores exatos de `worktreePath` e `branch`.",
        "3. Sinais de subida para Nível 3: se você identificar mais de 2 dúvidas de regra de negócio, impacto estrutural/schema, ou múltiplas exceções que exijam alinhamento (Mini-PRD + registro no tracker do projeto: GitHub Issue, Linear ou Markdown local em `docs/pera/`), defina `escalateToLevel3: true`, explique em `escalationReason` e liste as perguntas em `openQuestions`.",
        "4. Caso contrário, gere um plano curto (`summaryPlan`), `filesToTouch` e `verificationChecks` (incluindo testes Red->Green se lógica de negócio).",
        "5. EXIBIÇÃO OBRIGATÓRIA NO CHAT: escreva o plano curto completo em Markdown diretamente na sua resposta de texto no chat ANTES ou junto de chamar `t3_submit_output`, para que o usuário consiga lê-lo ao abrir a thread do step `plan` antes de aprovar.",
      ].join("\n"),
      returns: PlanSchema,
    });

    if (plan.value.escalateToLevel3 || plan.value.openQuestions.length > 2) {
      const esc = yield* ask("escalate-level-3", {
        kind: "escalation",
        title: "Sinal de Nível 3 detectado (>2 dúvidas ou risco estrutural). Como prosseguir?",
        choices: [
          {
            value: "stop-for-level-3",
            description: "Parar aqui e rodar Etapa 1 (`pera-fase-1`) + Nível 3.",
          },
          {
            value: "proceed-level-2",
            description: "Continuar em Nível 2 mesmo assim.",
          },
        ],
        data: plan.value,
      });
      if (Option.isNone(esc) || esc.value.choice === "stop-for-level-3") {
        return yield* stop(
          plan.value.escalationReason ?? "Escalonado para Nível 3 (Etapa 1 / Mini-PRD).",
        );
      }
    }

    const approvedPlan = yield* ask("approve-plan", {
      kind: "plan",
      title: "Aprovar plano curto de Nível 2 para implementação?",
      choices: [
        { value: "approve", description: "Iniciar implementação no workspace." },
        { value: "cancel", description: "Cancelar execução.", requireReason: true },
      ],
      data: plan.value,
    });
    if (Option.isNone(approvedPlan) || approvedPlan.value.choice !== "approve") {
      return yield* stop(
        Option.isSome(approvedPlan) && approvedPlan.value.reason
          ? `Plano rejeitado: ${approvedPlan.value.reason}`
          : "Plano não aprovado.",
      );
    }

    const followupWorkspace = resolveFollowupWorkspace(
      useWorktree,
      plan.value.worktreePath,
      plan.value.branch,
      payload.baseRef,
    );

    const impl = yield* agent("implement", {
      project: payload.project,
      model: implementerModel,
      workspace: followupWorkspace,
      runtimeMode: implementerRuntimeMode,
      timeout: "1 hour",
      brief: [
        "Implemente o plano aprovado de Nível 2 respeitando o AGENTS.md do repositório.",
        "",
        `DEMANDA: ${payload.task}`,
        `PLANO APROVADO:\n${plan.value.summaryPlan}`,
        `ARQUIVOS PREVISTOS: ${plan.value.filesToTouch.join(", ")}`,
        `VERIFICAÇÕES PREVISTAS: ${plan.value.verificationChecks.join(", ")}`,
        "",
        "INSTRUÇÕES:",
        "1. Leia o AGENTS.md (e CONTRIBUTING.md, se existir) e confirme branch atual (nunca trabalhe na branch protegida/base), HEAD e `git status`.",
        "2. Se o plano incluir testes de contrato, escreva os testes primeiro (Red) e implemente o mínimo (Green).",
        "3. Execute as validações reais definidas pelo projeto (ex.: testes, lint, typecheck, build, `pytest`, dry-run ou checagem de saída).",
        "4. Retorne `worktreePath` (`git rev-parse --show-toplevel`), `branch` (`git branch --show-current`), `filesChanged`, `checksRun` e `summary`.",
      ].join("\n"),
      returns: ImplSchema,
    });

    const verified = yield* step(
      "verify-workspace",
      { returns: WorkspaceVerifySchema },
      Effect.sync(() =>
        verifyGitWorkspace(impl.value.worktreePath, {
          desiredBranch: payload.branchName,
          fallbackTitle: payload.task,
          autoNormalizeBranch: useWorktree,
        }),
      ),
    );

    const reviewWorkspace = resolveFollowupWorkspace(
      useWorktree,
      verified.topLevel,
      verified.branch,
      payload.baseRef,
    );

    let uiResult: { readonly passed: boolean; readonly evidence: string } | null = null;
    if (hasUi) {
      const uiCheck = yield* agent("ui-check", {
        project: payload.project,
        model: PROFILES.readonlyComputerUse,
        workspace: reviewWorkspace,
        runtimeMode: DEFAULT_RUNTIME_MODE,
        timeout: "30 minutes",
        brief: [
          READONLY_GUARDRAILS,
          UI_VALIDATION_RULES,
          "",
          `DEMANDA: ${payload.task}`,
          `RESUMO DA IMPLEMENTAÇÃO:\n${impl.value.summary}`,
        ].join("\n"),
        returns: UiCheckSchema,
      });
      uiResult = { passed: uiCheck.value.passed, evidence: uiCheck.value.evidence };
    }

    const review1 = yield* agent("review-1", {
      project: payload.project,
      model: selectReviewer(critical),
      workspace: reviewWorkspace,
      runtimeMode: DEFAULT_RUNTIME_MODE,
      timeout: "30 minutes",
      brief: [
        "Atue como Revisor Técnico Independente (RODADA 1 — Completa).",
        READONLY_GUARDRAILS,
        REVIEW_RULES_P0_P1,
        "",
        `DEMANDA: ${payload.task}`,
        `PLANO APROVADO:\n${plan.value.summaryPlan}`,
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
          title: `Nível 2 — Limite de ${budget} correção(ões) atingido após Rodada ${fixRound + 1}. Como prosseguir?`,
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
              description: "Prosseguir para aprovação final mesmo com os achados pendentes.",
            },
            {
              value: "abort",
              description: "Abortar execução.",
              requireReason: true,
            },
          ],
          data: {
            round: fixRound + 1,
            findings: confirmedFindings,
          },
        });
        if (Option.isNone(decision) || decision.value.choice === "abort") {
          return yield* stop(
            Option.isSome(decision) && decision.value.reason
              ? `Revisão Nível 2 abortada no limite de ciclos: ${decision.value.reason}`
              : "Revisão Nível 2 abortada ao atingir o limite de ciclos.",
          );
        }
        if (decision.value.choice === "escalate-orchestrator") {
          const escalationReport = [
            "[WORKFLOW ESCALATION — nivel-2]",
            `Demanda: ${payload.task}`,
            `Workspace: ${verified.topLevel} (branch: ${verified.branch})`,
            `Configuração atual: tier=${tier}, critical=${critical}, hasUi=${hasUi}, correções executadas=${fixRound}`,
            "",
            "O workflow atingiu o limite de correções com achados P0/P1 confirmados pendentes:",
            JSON.stringify(confirmedFindings, null, 2),
            "",
            "AÇÃO ESPERADA DO ORQUESTRADOR:",
            "Analise os achados em modo somente leitura e proponha ao usuário o próximo passo (ex.: elevar `tier` para `critical` / `critical: true`, ajustar o plano técnico ou dividir a tarefa).",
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
        workspace: reviewWorkspace,
        runtimeMode: implementerRuntimeMode,
        timeout: "45 minutes",
        brief: [
          `Corrija APENAS os achados P0/P1 marcados como \`confirmed\` na Rodada ${fixRound}.`,
          "",
          `ACHADOS CONFIRMADOS PENDENTES (RODADA ${fixRound}):\n${JSON.stringify(confirmedFindings, null, 2)}`,
          "",
          "Revalide as validações reais definidas pelo projeto após as correções.",
        ].join("\n"),
        returns: ImplSchema,
      });
      fixSummary = fix.value.summary;

      const nextReview = yield* agent(`review-${fixRound + 1}`, {
        project: payload.project,
        model: selectReviewer(critical),
        workspace: reviewWorkspace,
        runtimeMode: DEFAULT_RUNTIME_MODE,
        timeout: "30 minutes",
        brief: [
          `Atue como Revisor Técnico Independente (RODADA ${fixRound + 1} — Checagem Cirúrgica).`,
          READONLY_GUARDRAILS,
          REVIEW_RULES_P0_P1,
          "",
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
      const finish = yield* ask("approve-finish", {
        kind: "delivery",
        title: `Nível 2 concluído (Veredito: ${finalVerdict.verdict}). Aprovar entrega?`,
        choices: [
          { value: "approve", description: "Entrega aprovada (seguir manualmente para commit/PR)." },
          { value: "abort", description: "Rejeitar entrega.", requireReason: true },
        ],
        data: {
          worktreePath: verified.topLevel,
          branch: verified.branch,
          filesChanged: impl.value.filesChanged,
          checksRun: impl.value.checksRun,
          uiResult,
          fixSummary,
          finalVerdict,
        },
      });

      if (Option.isNone(finish) || finish.value.choice !== "approve") {
        return yield* stop("Entrega Nível 2 não aprovada.");
      }
      approvalMode = "manual-approved";
    }

    if (payload.notifyThreadId?.trim()) {
      const completionReport = [
        "[WORKFLOW COMPLETED — nivel-2]",
        `Status: ${approvalMode} | Veredito: ${finalVerdict.verdict} | Correções usadas: ${fixRound}`,
        `Demanda: ${payload.task}`,
        `Workspace: ${verified.topLevel} | Branch: ${verified.branch}`,
        `Arquivos alterados: ${impl.value.filesChanged.join(", ") || "(nenhum listado)"}`,
        `Verificações: ${impl.value.checksRun.join("; ") || "(nenhuma listada)"}`,
        uiResult ? `UI Check: passed=${uiResult.passed} — ${uiResult.evidence}` : "",
        "",
        "AÇÃO ESPERADA DO ORQUESTRADOR:",
        "O workflow concluiu com sucesso. Continue o fluxo (apresente o resumo final ao usuário ou dispare a próxima etapa pendente).",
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
      worktreePath: verified.topLevel,
      branch: verified.branch,
      verdict: finalVerdict.verdict,
      fixRoundsUsed: fixRound,
    };
  }),
);
