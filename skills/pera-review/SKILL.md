---
name: pera-review
description: Use when running an independent read-only P0/P1 code review in an interactive Orca or T3 Code chat (following the 1+1 convergence ceiling) using the active readonlyGeneral or readonlyCritical profile, without posting directly to GitHub. Do NOT use for writing fixes or for style/nit reviews.
---

# PERA Review — Revisão Independente P0/P1 + Teto 1+1 (Orca + T3 Code)

Executa auditoria técnica independente e estritamente somente leitura em contexto limpo usando o perfil `readonlyGeneral` ou `readonlyCritical`.

## Passo a passo obrigatório

1. **Escolha o perfil de revisor:**
   - Use `readonlyGeneral` para tarefas normais.
   - Use `readonlyCritical` para tarefas de risco material (migrations, segurança, secrets, contratos críticos, fusos/UTC, auditoria de testes congelados).
2. **Delegue em contexto limpo conforme o ambiente:**
   - **No Orca:** resolva o perfil com `node ~/.agents/pera/bin/pera-model.mjs get <perfil> --json` (Windows PowerShell: `node "$env:USERPROFILE\.agents\pera\bin\pera-model.mjs" get <perfil> --json`, pois o `node.exe` não expande `~`), grave o brief em um arquivo temporário e dispare um **novo worker limpo** via:
     `orca orchestration worker-start --environment local --worktree current <orcaFlags> --spec-file <arquivo>` *(em Bot, adicione `--item <n>` e `--worktree path:<worktreePath>` quando revisar outro worktree)*.
   - **No T3 Code:** leia `~/.t3/workflows/lib/models.ts` e delegue via `delegate_task` (`role: "review"`) mapeando `instanceId` → `target.providerInstanceId`, `model` → `target.model`, `options` → `target.options` (veja `pera-models`).
   - Passe no brief **apenas**:
     - O Mini-PRD (corpo da Issue) e o Plano Técnico aprovado (se houver);
     - O `AGENTS.md` aplicável e o escopo do diff (`git status` / `git diff` ou `git diff <base>...HEAD`);
     - A rodada explícita: **RODADA 1 (Completa)** ou **RODADA 2 (Checagem Cirúrgica)** (neste caso, passe também os achados confirmados da Rodada 1).
3. **Regras estritas a incluir no prompt do revisor:**
   - **Somente leitura:** proibido editar arquivos, alterar estado do Git, delegar ou postar no GitHub.
   - **Foco exclusivo em P0/P1 (`CHANGES_REQUIRED` apenas com P0/P1 confirmado):** bug lógico confirmado, Critério de Aceite não atendido, violação de Restrição aprovada, falha de segurança, secrets expostos, risco de corrupção de dados/schema, regressão real, ou adulteração/enfraquecimento/`skip` de testes congelados.
   - **Proibido bloquear ou reportar P2/P3/nits:** estilo, formatação, lint/typecheck já cobertos por CI, preferência subjetiva ou refatorações opcionais.
   - **Evidência antes de bloqueio:** exigir `arquivo`, `linha`, `severidade (P0/P1)`, `impacto` e separação explícita entre **Defeito Confirmado** e **Hipótese** (hipóteses nunca bloqueiam).
   - **Teto de convergência (1 + 1):** na **RODADA 2**, verificar **exclusivamente** se os defeitos P0/P1 confirmados da Rodada 1 foram corrigidos sem regressão óbvia — proibido caçar novos apontamentos.
4. **Handoff:**
   - Nunca publique o resultado no GitHub automaticamente. Apresente o veredito (`APROVADO` ou `AJUSTES NECESSÁRIOS`) e os achados P0/P1 ao usuário no chat (ou no comentário do Item no Orca) primeiro.
