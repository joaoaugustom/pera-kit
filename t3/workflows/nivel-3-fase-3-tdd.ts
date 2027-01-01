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
  TDD_IMMUTABILITY_LOCK,
  UI_VALIDATION_RULES,
  commitFrozenRedTests,
  createCommitRedSchema,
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

const Nivel3Fase3TddPayload = Schema.Struct({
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
  autoFreezeRedTests: Schema.optional(Schema.Boolean),
  autoApproveDelivery: Schema.optional(Schema.Boolean),
  notifyThreadId: Schema.optional(Schema.String),
});

const RedTestsSchema = Schema.Struct({
  worktreePath: Schema.String,
  branch: Schema.String,
  testFiles: Schema.Array(Schema.String),
  failureEvidence: Schema.String,
  summary: Schema.String,
});

const GreenImplSchema = Schema.Struct({
  escapeHatchTriggered: Schema.Boolean,
  escapeHatchReason: Schema.optional(Schema.String),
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
const CommitRedSchema = createCommitRedSchema();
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
  "nivel-3-fase-3-tdd",
  {
    version: 2,
    payload: Nivel3Fase3TddPayload,
    asks: {
      freeze: "Congelar testes Red (Fase 3A)?",
      escape: "Rota de fuga TDD acionada na Fase 3B",
      review_limit: "Limite de ciclos de revisão atingido",
      delivery: "Aprovar entrega final (Fase 3B TDD)?",
    },
  },
  Effect.fn(function* (payload) {
    const useWorktree = payload.useWorktree ?? true;
    const baseRef = payload.baseRef?.trim() || "main";
    const tier = payload.tier ?? "general";
    const critical = payload.critical ?? false;
    const hasUi = payload.hasUi ?? false;
    const autoFreezeRedTests = payload.autoFreezeRedTests ?? true;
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
    const issueNumber = issue.key.replace(/^#/, "");

    yield* title(`N3-3 TDD ${issue.displayKey}: ${issue.title.slice(0, 100)}`);

    const commentsText = formatIssueComments(issue.comments);
    const initialWorkspace = resolveInitialWorkspace(
      useWorktree,
      useWorktree ? baseRef : payload.baseRef,
    );

    const red = yield* agent("red-tests", {
      project: payload.project,
      model: implementerModel,
      workspace: initialWorkspace,
      runtimeMode: implementerRuntimeMode,
      issue: { project: payload.project, url: payload.issueUrl },
      timeout: "45 minutes",
      brief: [
        `ETAPA 3 — FASE 3A (Preparação e Testes Red) do registro do tracker do projeto ${issue.displayKey} (GitHub Issue, Linear ou Markdown local em docs/pera/).`,
        blockDirective,
        "",
        `MINI-PRD (CORPO):\n${issue.body}`,
        "",
        `COMENTÁRIOS / PLANO TÉCNICO:\n${commentsText}`,
        "",
        "INSTRUÇÕES ESTRITAS:",
        "1. Leia o AGENTS.md (e CONTRIBUTING.md, se existir) do repositório para descobrir comandos reais de validação, branch base e regras do projeto; confirme branch atual (não trabalhe na branch protegida/base), HEAD e `git status`.",
        "2. Escreva APENAS os testes de contrato definidos na Estratégia de Verificação da Issue cobrindo os Critérios de Aceite (para regras críticas, estruture como tabela de dados / Tests as Data).",
        "3. PROIBIDO implementar código de produção nesta fase.",
        "4. Execute os novos testes e comprove que FALHAM pelo motivo esperado (Red).",
        "5. Retorne `worktreePath` (`git rev-parse --show-toplevel`), `branch` (`git branch --show-current`), `testFiles` (caminhos relativos à raiz do repo), `failureEvidence` e `summary`.",
      ].join("\n"),
      returns: RedTestsSchema,
    });

    const verified3A = yield* step(
      "verify-workspace-3a",
      { returns: WorkspaceVerifySchema },
      Effect.sync(() =>
        verifyGitWorkspace(red.value.worktreePath, {
          desiredBranch: payload.branchName,
          fallbackTitle: issue.title,
          autoNormalizeBranch: useWorktree,
        }),
      ),
    );

    const sharedWorkspace = resolveFollowupWorkspace(
      useWorktree,
      verified3A.topLevel,
      verified3A.branch,
      payload.baseRef,
    );

    const reviewRed1 = yield* agent("review-red-1", {
      project: payload.project,
      model: selectReviewer(critical),
      workspace: sharedWorkspace,
      runtimeMode: DEFAULT_RUNTIME_MODE,
      timeout: "30 minutes",
      brief: [
        `Atue como Revisor Técnico Independente da FASE 3A (Red) para a Issue ${issue.displayKey} — RODADA 1 (Completa).`,
        READONLY_GUARDRAILS,
        REVIEW_RULES_P0_P1,
        "IMPORTANTE: NÃO poste nada no GitHub.",
        "",
        blockDirective,
        `MINI-PRD:\n${issue.body}`,
        `PLANO TÉCNICO:\n${commentsText}`,
        `ARQUIVOS DE TESTE CRIADOS: ${red.value.testFiles.join(", ")}`,
        "Inspecione `git status` e `git diff` garantindo que apenas testes previstos foram criados e não há código de produção alterado prematuramente.",
      ].join("\n"),
      returns: ReviewVerdictSchema,
    });

    let budget3A = clampMaxReviewFixes(payload.maxReviewFixes);
    let fixRound3A = 0;
    let limitCycle3A = 0;
    let finalTestFiles = red.value.testFiles;
    let finalFailureEvidence = red.value.failureEvidence;
    let currentReview3A = reviewRed1.value;

    while (hasConfirmedBlocker(currentReview3A)) {
      const confirmedFindings3A = currentReview3A.findings.filter(
        (f) => f.classification === "confirmed",
      );

      if (fixRound3A >= budget3A) {
        limitCycle3A += 1;
        const decision = yield* ask(`review-red-limit-${limitCycle3A}`, {
          kind: "review_limit",
          title: `Fase 3A Red (${issue.displayKey}) — Limite de ${budget3A} correção(ões) atingido após Rodada ${fixRound3A + 1}. Como prosseguir?`,
          choices: [
            {
              value: "retry-one-more",
              description: "Autorizar +1 ciclo de correção e checagem cirúrgica na Fase 3A.",
            },
            {
              value: "escalate-orchestrator",
              description:
                "Enviar relatório ao orquestrador para analisar o cenário (elevar tier/modelo ou ajustar o plano).",
            },
            {
              value: "proceed-anyway",
              description: "Prosseguir para aprovação de congelamento mesmo com os achados pendentes.",
            },
            {
              value: "abort",
              description: "Abortar execução antes do congelamento.",
              requireReason: true,
            },
          ],
          links: [{ label: issue.displayKey, url: issue.url }],
          data: {
            round: fixRound3A + 1,
            findings: confirmedFindings3A,
          },
        });
        if (Option.isNone(decision) || decision.value.choice === "abort") {
          return yield* stop(
            Option.isSome(decision) && decision.value.reason
              ? `Revisão Fase 3A abortada no limite de ciclos: ${decision.value.reason}`
              : "Revisão Fase 3A abortada ao atingir o limite de ciclos.",
          );
        }
        if (decision.value.choice === "escalate-orchestrator") {
          const escalationReport = [
            "[WORKFLOW ESCALATION — nivel-3-fase-3-tdd / Fase 3A Red]",
            `Issue: ${issue.displayKey} (${issue.url})${payload.block?.trim() ? ` | Bloco: ${payload.block.trim()}` : ""}`,
            `Workspace: ${verified3A.topLevel} (branch: ${verified3A.branch})`,
            `Configuração atual: tier=${tier}, critical=${critical}, hasUi=${hasUi}, correções 3A executadas=${fixRound3A}`,
            "",
            "A Fase 3A (Testes Red) atingiu o limite de correções com achados P0/P1 confirmados pendentes:",
            JSON.stringify(confirmedFindings3A, null, 2),
            "",
            "AÇÃO ESPERADA DO ORQUESTRADOR:",
            "Analise os achados em modo somente leitura e proponha ao usuário o próximo passo (ex.: elevar `tier` para `critical` / `critical: true`, ajustar o plano técnico ou dividir o bloco).",
          ].join("\n");

          const notify = yield* step(
            `notify-orchestrator-escalation-3a-${limitCycle3A}`,
            { returns: NotifyOrchestratorSchema },
            Effect.promise(() => notifyOrchestratorThread(payload.notifyThreadId, escalationReport)),
          );
          return yield* stop(
            notify.notified
              ? `Relatório de limite de ciclos na Fase 3A (${fixRound3A}x) enviado ao orquestrador (${notify.threadId}).`
              : `Escalado para o orquestrador após ${fixRound3A}x correções na Fase 3A (notificação não enviada: ${notify.error ?? notify.skippedReason}).`,
          );
        }
        if (decision.value.choice === "proceed-anyway") {
          break;
        }
        if (decision.value.choice === "retry-one-more") {
          budget3A += 1;
        }
      }

      fixRound3A += 1;
      const fixRed = yield* agent(`fix-red-${fixRound3A}`, {
        project: payload.project,
        model: implementerModel,
        workspace: sharedWorkspace,
        runtimeMode: implementerRuntimeMode,
        timeout: "30 minutes",
        brief: [
          `Corrija APENAS os achados P0/P1 confirmados da revisão 3A (Rodada ${fixRound3A}) nos testes Red (sem implementar código de produção).`,
          `ACHADOS CONFIRMADOS PENDENTES:\n${JSON.stringify(confirmedFindings3A, null, 2)}`,
          "Re-execute os testes para comprovar falha esperada (Red) e retorne `testFiles` e `failureEvidence` atualizados.",
        ].join("\n"),
        returns: RedTestsSchema,
      });
      finalTestFiles = fixRed.value.testFiles;
      finalFailureEvidence = fixRed.value.failureEvidence;

      const nextReviewRed = yield* agent(`review-red-${fixRound3A + 1}`, {
        project: payload.project,
        model: selectReviewer(critical),
        workspace: sharedWorkspace,
        runtimeMode: DEFAULT_RUNTIME_MODE,
        timeout: "30 minutes",
        brief: [
          `Atue como Revisor Técnico Independente da FASE 3A (Red) para a Issue ${issue.displayKey} — RODADA ${fixRound3A + 1} (Checagem Cirúrgica).`,
          READONLY_GUARDRAILS,
          REVIEW_RULES_P0_P1,
          "IMPORTANTE: NÃO poste nada no GitHub.",
          `ACHADOS CONFIRMADOS PENDENTES DA RODADA ${fixRound3A}:\n${JSON.stringify(confirmedFindings3A, null, 2)}`,
          `Verifique EXCLUSIVAMENTE se os defeitos P0/P1 confirmados pendentes da Rodada ${fixRound3A} foram corrigidos.`,
        ].join("\n"),
        returns: ReviewVerdictSchema,
      });
      currentReview3A = nextReviewRed.value;
    }

    const finalReview3A = currentReview3A;
    const canAutoFreezeRed =
      autoFreezeRedTests &&
      finalReview3A.verdict === "APPROVED" &&
      !hasConfirmedBlocker(finalReview3A);

    let freezeMode: "auto-approved" | "manual-approved" = "auto-approved";
    if (!canAutoFreezeRed) {
      const freezeDecision = yield* ask("freeze-red-tests", {
        kind: "freeze",
        title: `Fase 3A (${issue.displayKey}) — Aprovar testes Red e executar commit de congelamento?`,
        choices: [
          {
            value: "freeze-and-continue",
            description: `Commitar \`test: add red tests for #${issueNumber}\` e iniciar Fase 3B em thread limpa.`,
          },
          {
            value: "abort",
            description: "Parar antes do commit de congelamento.",
            requireReason: true,
          },
        ],
        links: [{ label: issue.displayKey, url: issue.url }],
        data: {
          worktreePath: verified3A.topLevel,
          branch: verified3A.branch,
          testFiles: finalTestFiles,
          failureEvidence: finalFailureEvidence,
          review3A: finalReview3A,
        },
      });

      if (Option.isNone(freezeDecision) || freezeDecision.value.choice !== "freeze-and-continue") {
        return yield* stop("Congelamento dos testes Red (Fase 3A) não aprovado.");
      }
      freezeMode = "manual-approved";
    }

    const frozenCommit = yield* step(
      "commit-red-tests",
      { returns: CommitRedSchema },
      Effect.sync(() => commitFrozenRedTests(verified3A.topLevel, issueNumber, finalTestFiles)),
    );

    const green = yield* agent("green-impl", {
      project: payload.project,
      model: implementerModel,
      workspace: sharedWorkspace,
      runtimeMode: implementerRuntimeMode,
      issue: { project: payload.project, url: payload.issueUrl },
      timeout: "1 hour",
      brief: [
        `ETAPA 3 — FASE 3B (Implementação Green + Refactor) do registro do tracker do projeto ${issue.displayKey} em thread limpa.`,
        blockDirective,
        "",
        TDD_IMMUTABILITY_LOCK,
        `COMMIT DE CONGELAMENTO: ${frozenCommit.commitSha} (${frozenCommit.message})`,
        `ARQUIVOS CONGELADOS (INTOCADOS): ${finalTestFiles.join(", ")}`,
        "",
        `MINI-PRD (CORPO):\n${issue.body}`,
        `PLANO TÉCNICO:\n${commentsText}`,
        "",
        "INSTRUÇÕES:",
        "1. Implemente o código mínimo necessário para fazer os testes congelados passarem (Green) e refatore mantendo o comportamento e as Restrições do Mini-PRD.",
        "2. Se houver alteração de banco, script ou migração, rode dry-run / oráculo local primeiro.",
        "3. Execute as validações reais definidas pelo projeto (ex.: suíte completa de testes, lint, typecheck, build, `pytest`, dry-run ou checagem de saída), conforme `AGENTS.md`, manifestos ou scripts locais.",
        "4. Retorne `filesChanged`, `commandsRun`, `acceptanceCriteriaStatus` e `summary`.",
      ].join("\n"),
      returns: GreenImplSchema,
    });

    let escapeHatchSeen = false;
    if (green.value.escapeHatchTriggered) {
      escapeHatchSeen = true;
      const esc = yield* ask("tdd-escape-hatch", {
        kind: "escape",
        title: `Rota de fuga TDD acionada na Fase 3B (${issue.displayKey}). Como prosseguir?`,
        choices: [
          { value: "abort-for-manual-fix", description: "Parar para revisão humana do teste." },
          { value: "continue-anyway", description: "Seguir para revisão mesmo assim." },
        ],
        data: {
          reason: green.value.escapeHatchReason,
          summary: green.value.summary,
        },
      });
      if (Option.isNone(esc) || esc.value.choice === "abort-for-manual-fix") {
        return yield* stop(green.value.escapeHatchReason ?? "Rota de fuga TDD acionada.");
      }
    }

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
          `RESUMO 3B:\n${green.value.summary}`,
        ].join("\n"),
        returns: UiValidationSchema,
      });
      uiResult = {
        passed: uiCheck.value.passed,
        routesChecked: uiCheck.value.routesChecked,
        evidence: uiCheck.value.evidence,
      };
    }

    const reviewGreen1 = yield* agent("review-green-1", {
      project: payload.project,
      model: selectReviewer(critical),
      workspace: sharedWorkspace,
      runtimeMode: DEFAULT_RUNTIME_MODE,
      timeout: "30 minutes",
      brief: [
        `Atue como Revisor Técnico Independente da FASE 3B (Green) para a Issue ${issue.displayKey} — RODADA 1 (Completa).`,
        READONLY_GUARDRAILS,
        REVIEW_RULES_P0_P1,
        "IMPORTANTE: NÃO poste nada no GitHub.",
        "",
        blockDirective,
        `VERIFICAÇÃO OBRIGATÓRIA DE INTEGRIDADE DOS TESTES CONGELADOS: rode \`git diff ${frozenCommit.commitSha} -- ${finalTestFiles.join(" ")}\` e confirme que NENHUM teste da Fase 3A foi alterado, enfraquecido ou marcado com skip (` +
          "`frozenTestsUntouched` deve refletir a verdade).",
        "",
        `MINI-PRD:\n${issue.body}`,
        `PLANO TÉCNICO:\n${commentsText}`,
        `COMANDOS EXECUTADOS NA 3B: ${green.value.commandsRun.join("; ")}`,
      ].join("\n"),
      returns: ReviewVerdictSchema,
    });

    let budget3B = clampMaxReviewFixes(payload.maxReviewFixes);
    let fixRound3B = 0;
    let limitCycle3B = 0;
    let currentVerdict3B = reviewGreen1.value;
    let fixSummary3B: string | null = null;

    while (hasConfirmedBlocker(currentVerdict3B, { requireFrozenTestsUntouched: true })) {
      const confirmedFindings3B = currentVerdict3B.findings.filter(
        (f) => f.classification === "confirmed",
      );
      const frozenTestsViolated = currentVerdict3B.frozenTestsUntouched === false;

      if (fixRound3B >= budget3B) {
        limitCycle3B += 1;
        const decision = yield* ask(`review-green-limit-${limitCycle3B}`, {
          kind: "review_limit",
          title: `Fase 3B TDD (${issue.displayKey}) — Limite de ${budget3B} correção(ões) atingido após Rodada ${fixRound3B + 1}. Como prosseguir?`,
          choices: [
            {
              value: "retry-one-more",
              description: "Autorizar +1 ciclo de correção e checagem cirúrgica na Fase 3B.",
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
            round: fixRound3B + 1,
            frozenTestsViolated,
            findings: confirmedFindings3B,
          },
        });
        if (Option.isNone(decision) || decision.value.choice === "abort") {
          return yield* stop(
            Option.isSome(decision) && decision.value.reason
              ? `Revisão Fase 3B TDD abortada no limite de ciclos: ${decision.value.reason}`
              : "Revisão Fase 3B TDD abortada ao atingir o limite de ciclos.",
          );
        }
        if (decision.value.choice === "escalate-orchestrator") {
          const escalationReport = [
            "[WORKFLOW ESCALATION — nivel-3-fase-3-tdd / Fase 3B Green]",
            `Issue: ${issue.displayKey} (${issue.url})${payload.block?.trim() ? ` | Bloco: ${payload.block.trim()}` : ""}`,
            `Workspace: ${verified3A.topLevel} (branch: ${verified3A.branch}) | Commit Red: ${frozenCommit.commitSha}`,
            `Configuração atual: tier=${tier}, critical=${critical}, hasUi=${hasUi}, correções 3B executadas=${fixRound3B}, frozenTestsViolated=${frozenTestsViolated}`,
            "",
            "A Fase 3B (Green) atingiu o limite de correções com achados P0/P1 confirmados pendentes:",
            JSON.stringify(confirmedFindings3B, null, 2),
            "",
            "AÇÃO ESPERADA DO ORQUESTRADOR:",
            "Analise os achados em modo somente leitura e proponha ao usuário o próximo passo (ex.: elevar `tier` para `critical` / `critical: true`, ajustar o plano técnico ou revisar os testes congelados).",
          ].join("\n");

          const notify = yield* step(
            `notify-orchestrator-escalation-3b-${limitCycle3B}`,
            { returns: NotifyOrchestratorSchema },
            Effect.promise(() => notifyOrchestratorThread(payload.notifyThreadId, escalationReport)),
          );
          return yield* stop(
            notify.notified
              ? `Relatório de limite de ciclos na Fase 3B (${fixRound3B}x) enviado ao orquestrador (${notify.threadId}).`
              : `Escalado para o orquestrador após ${fixRound3B}x correções na Fase 3B (notificação não enviada: ${notify.error ?? notify.skippedReason}).`,
          );
        }
        if (decision.value.choice === "proceed-anyway") {
          break;
        }
        if (decision.value.choice === "retry-one-more") {
          budget3B += 1;
        }
      }

      fixRound3B += 1;
      const fixGreen = yield* agent(`fix-green-${fixRound3B}`, {
        project: payload.project,
        model: implementerModel,
        workspace: sharedWorkspace,
        runtimeMode: implementerRuntimeMode,
        timeout: "45 minutes",
        brief: [
          `Corrija APENAS os achados P0/P1 confirmados da Rodada ${fixRound3B} da Fase 3B.`,
          TDD_IMMUTABILITY_LOCK,
          `ARQUIVOS CONGELADOS (INTOCADOS): ${finalTestFiles.join(", ")}`,
          frozenTestsViolated
            ? `ATENÇÃO: a revisão sinalizou violação de imutabilidade (\`frozenTestsUntouched: false\`). Restaure os arquivos congelados para o commit ${frozenCommit.commitSha} antes de validar ou acione a rota de fuga se houver erro legítimo no teste.`
            : "",
          `ACHADOS CONFIRMADOS PENDENTES:\n${JSON.stringify(confirmedFindings3B, null, 2)}`,
          "Revalide as validações reais definidas pelo projeto (ex.: suíte completa, lint, typecheck, build).",
        ]
          .filter(Boolean)
          .join("\n"),
        returns: GreenImplSchema,
      });
      fixSummary3B = fixGreen.value.summary;

      if (fixGreen.value.escapeHatchTriggered) {
        escapeHatchSeen = true;
        const esc = yield* ask(`tdd-escape-hatch-fix-${fixRound3B}`, {
          kind: "escape",
          title: `Rota de fuga TDD acionada na correção ${fixRound3B} da Fase 3B (${issue.displayKey}). Como prosseguir?`,
          choices: [
            { value: "abort-for-manual-fix", description: "Parar para revisão humana do teste." },
            { value: "continue-anyway", description: "Seguir para revisão mesmo assim." },
          ],
          data: {
            reason: fixGreen.value.escapeHatchReason,
            summary: fixGreen.value.summary,
          },
        });
        if (Option.isNone(esc) || esc.value.choice === "abort-for-manual-fix") {
          return yield* stop(fixGreen.value.escapeHatchReason ?? "Rota de fuga TDD acionada.");
        }
      }

      const nextReviewGreen = yield* agent(`review-green-${fixRound3B + 1}`, {
        project: payload.project,
        model: selectReviewer(critical),
        workspace: sharedWorkspace,
        runtimeMode: DEFAULT_RUNTIME_MODE,
        timeout: "30 minutes",
        brief: [
          `Atue como Revisor Técnico Independente da FASE 3B (Green) para a Issue ${issue.displayKey} — RODADA ${fixRound3B + 1} (Checagem Cirúrgica).`,
          READONLY_GUARDRAILS,
          REVIEW_RULES_P0_P1,
          "IMPORTANTE: NÃO poste nada no GitHub.",
          `Confirme também \`git diff ${frozenCommit.commitSha} -- ${finalTestFiles.join(" ")}\` vazio (testes congelados intocados; \`frozenTestsUntouched\` deve refletir a verdade).`,
          `ACHADOS CONFIRMADOS PENDENTES DA RODADA ${fixRound3B}:\n${JSON.stringify(confirmedFindings3B, null, 2)}`,
          `Verifique EXCLUSIVAMENTE se os defeitos P0/P1 confirmados pendentes da Rodada ${fixRound3B} foram corrigidos sem regressão óbvia.`,
        ].join("\n"),
        returns: ReviewVerdictSchema,
      });
      currentVerdict3B = nextReviewGreen.value;
    }

    const finalVerdict3B = currentVerdict3B;
    const canAutoApproveDelivery =
      autoApproveDelivery &&
      finalVerdict3B.verdict === "APPROVED" &&
      !hasConfirmedBlocker(finalVerdict3B, { requireFrozenTestsUntouched: true }) &&
      !escapeHatchSeen &&
      (!hasUi || uiResult?.passed === true);

    let approvalMode: "auto-approved" | "manual-approved" = "auto-approved";
    if (!canAutoApproveDelivery) {
      const delivery = yield* ask("approve-delivery", {
        kind: "delivery",
        title: `Fase 3B TDD (${issue.displayKey}) concluída — Veredito: ${finalVerdict3B.verdict}. Aprovar entrega?`,
        choices: [
          { value: "approve", description: "Aprovar entrega para commit/PR manual." },
          { value: "reject", description: "Rejeitar entrega.", requireReason: true },
        ],
        links: [{ label: issue.displayKey, url: issue.url }],
        data: {
          worktreePath: verified3A.topLevel,
          branch: verified3A.branch,
          frozenCommit,
          filesChanged: green.value.filesChanged,
          commandsRun: green.value.commandsRun,
          acceptanceCriteriaStatus: green.value.acceptanceCriteriaStatus,
          uiResult,
          fixSummary3B,
          finalVerdict3B,
        },
      });

      if (Option.isNone(delivery) || delivery.value.choice !== "approve") {
        return yield* stop("Entrega Fase 3B TDD não aprovada.");
      }
      approvalMode = "manual-approved";
    }

    if (payload.notifyThreadId?.trim()) {
      const completionReport = [
        "[WORKFLOW COMPLETED — nivel-3-fase-3-tdd]",
        `Issue: ${issue.displayKey} (${issue.url})${payload.block?.trim() ? ` | Bloco: ${payload.block.trim()}` : ""}`,
        `Status: ${approvalMode} | Freeze 3A: ${freezeMode} | Veredito 3B: ${finalVerdict3B.verdict}`,
        `Correções usadas: 3A=${fixRound3A}, 3B=${fixRound3B}`,
        `Workspace: ${verified3A.topLevel} | Branch: ${verified3A.branch} | Commit Red: ${frozenCommit.commitSha}`,
        `Arquivos alterados: ${green.value.filesChanged.join(", ") || "(nenhum listado)"}`,
        `Comandos: ${green.value.commandsRun.join("; ") || "(nenhum listado)"}`,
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
      freezeMode,
      issue: issue.displayKey,
      worktreePath: verified3A.topLevel,
      branch: verified3A.branch,
      frozenCommitSha: frozenCommit.commitSha,
      verdict: finalVerdict3B.verdict,
      fixRounds3A: fixRound3A,
      fixRounds3B: fixRound3B,
    };
  }),
);
