---
name: pera-models
description: Use when delegating subtasks in an interactive Orca or T3 Code session so model selection, agent/provider, and effort/options follow the active PERA profiles (~/.agents/pera/models.json in Orca; ~/.t3/workflows/lib/models.ts in T3 Code). Do NOT use inside durable T3 workflows (workflows import models.ts directly).
---

# PERA Models — Seleção e Delegação de Perfis (Orca + T3 Code)

Esta skill garante que sessões interativas e Bots (Antigravity, Codex, OpenCode ou Claude) usem exatamente os 10 perfis canônicos PERA, sem hardcode ou troca silenciosa de provider.

## Limiar de Execução Direta vs Delegação (`implementer*`)

- O orquestrador **pode** editar diretamente **em qualquer nível** (inclusive ajustes triviais dentro de Nível 2 ou 3) quando for uma edição pequena, óbvia e mecânica (1–2 arquivos, poucas linhas: atualizar status em `README`/`ROADMAP`/doc, typo, copy, link ou config simples), **sem lógica de negócio**, **sem alteração de comportamento** e **sem impacto em testes/contratos**.
- Qualquer **implementação real de código** de Nível 2 ou Fase 3 (mesmo se o plano não citar literalmente "chame o implementador"), mudança com **lógica, testes, schema/banco ou múltiplos arquivos**, ou **imprevisto de código/lógica/contrato** deve ser **delegada** usando o perfil `implementer*` adequado, após diagnóstico somente leitura (`readonlySimple` / `readonlyGeneral`) quando necessário.

## Os 10 perfis canônicos

- `orchestratorSimple`: orquestração simples, tarefas Nível 1/2, roteamento e planejamentos leves.
- `orchestratorGeneral`: orquestração geral/complexa, Nível 3 Fase 1/Fase 2 e coordenação de múltiplos blocos.
- `implementerSimple`: tarefas simples e mecânicas (`tier: "simple"`).
- `implementerGeneral`: implementação normal (`tier: "general"`).
- `implementerCritical`: implementação difícil/complexa — banco, fusos/UTC, contratos críticos (`tier: "critical"`).
- `readonlySimple`: leitura, busca e auditoria simples ou consultas delimitadas (somente leitura).
- `readonlyGeneral`: investigação e code review normal (`critical: false`, somente leitura).
- `readonlyCritical`: investigação crítica e code review de alto risco (`critical: true`, somente leitura).
- `readonlyComputerUse`: validação visual/UI em navegador (`hasUi: true`, somente leitura).
- `readonlyResearch`: pesquisa web ampla e exploratória sem alvo ou escopo definido (somente leitura; exclusivo `antigravity` / `gemini-helium` `high`; protegido de `switch-all`, inclusive `--force`). Priorizar fontes primárias, confrontar fontes, incluir links e separar inferências. Consultas simples ou delimitadas ficam em `readonlySimple` (escalar para `readonlyResearch` se virar exploratória). Sem etapa obrigatória ou troca silenciosa.

## A. Execução no Orca (Bot `pera` ou Chat Orca)

1. **Fonte única de verdade:** `~/.agents/pera/models.json`. Resolva o perfil antes de delegar (no Windows PowerShell, use `"$env:USERPROFILE\.agents\pera\bin\pera-model.mjs"`, pois `node.exe` não expande `~`):
   ```bash
   node ~/.agents/pera/bin/pera-model.mjs get <perfil> --json
   ```
   *(Para trocar rapidamente quando bater cota: `node ~/.agents/pera/bin/pera-model.mjs switch <perfil> <provider>`, `switch-all <provider>`, `set <perfil> ...` ou sem argumentos para menu interativo; Windows PowerShell: `node "$env:USERPROFILE\.agents\pera\bin\pera-model.mjs" switch <perfil> <provider>`.)*
2. **Delegação multi-provider via `orca orchestration worker-start`:**
   - Use `--environment local`, os `orcaFlags` retornados (`--agent <agent> --model <model>` e `--effort <effort>` apenas quando não for `null`) e `--spec-file <arquivo>` para briefs multilinha.
   - Em um **Bot do Orca**, passe sempre `--item <n>` para vincular o worker ao Item.
   - **Propriedade do Git e restrição do OpenCode:** crie worktree novo (`orca worktree create --base-branch <staging|main>`) e normalize a branch com `node ~/.agents/pera/bin/pera-git-guard.mjs verify-workspace ...` (Windows PowerShell: `node "$env:USERPROFILE\.agents\pera\bin\pera-git-guard.mjs" verify-workspace ...`) **apenas para tarefas de escrita/implementação**, passando `--worktree path:<worktreePath>` ao worker. Para tarefas **somente leitura (`readonly*`)** — mesmo quando `requiresExistingWorktree: true` (caso do `opencode`, ex.: `readonlySimple`) — **nunca** crie worktree/branch extra: passe `--worktree path:<repoRoot>` ou o caminho de um worktree já existente da tarefa. **Proíba workers implementadores de criar/trocar branch, fazer commit, push ou abrir PR.**
   - **Nunca dispare `orchestratorSimple` / `orchestratorGeneral` como worker no Orca:** esses perfis definem apenas o modelo do próprio Bot/coordenador (`orca bot set`). Para pesquisa web ampla sem alvo ou escopo definido, use **`readonlyResearch`**. Para as demais auditorias, investigações, diagnósticos ou coletas de contexto antes de planejar/codar, delegue para **`readonlySimple`**, **`readonlyGeneral`** ou **`readonlyCritical`** conforme o risco.
   - Para **pesquisas/leituras rápidas no mesmo workspace e mesmo provider**, prefira subagentes read-only nativos (sem abrir Orca worker desnecessário).
   - Para `readonly*` via `worker-start`, inclua instruções explícitas de somente leitura (proibido editar arquivos, alterar Git ou postar no GitHub).
   - Para `readonlyComputerUse`, instrua o worker a usar `orca browser` em modo somente leitura.

## B. Execução no T3 Code (preservado intacto)

1. **Fonte única de verdade:** leia `~/.t3/workflows/lib/models.ts` para obter os perfis ativos em `PROFILES`.
2. **Como chamar `delegate_task` no T3 Code:**
   - Chame `orchestrator_capabilities` uma vez por thread antes do primeiro `delegate_task`.
   - Converta o perfil de `models.ts` para o parâmetro `target` do `delegate_task`:
     - `target.providerInstanceId` = `profile.instanceId` (`"codex"`, `"antigravity"`, `"opencode"`, `"claudeAgent"`)
     - `target.model` = `profile.model` *(no OpenCode sempre no formato `provider/model`, ex.: `"opencode/muse-ember-1.1-free"`)*
     - `target.options` = `profile.options` (ex.: `[{ id: "thought_level", value: "medium" }]`, `[{ id: "reasoningEffort", value: "low" }]` ou `[{ id: "variant", value: "max" }]`)
   - Use `isolation: "worktree"` sempre que duas tarefas filhas (ou pai e filho) puderem editar arquivos do repositório ao mesmo tempo.
   - Para subagentes `readonly*`, inclua instruções explícitas de somente leitura (proibido editar arquivos, alterar Git ou postar no GitHub).

## Falha de provider/modelo (ambos os ambientes)

- Se o provider ou modelo configurado estiver indisponível ou sem cota, pare e informe o usuário (ou coloque o Item em `Needs you` no Orca) antes de trocar. **Nunca troque de modelo ou provider silenciosamente.**
