# Guia Prático PERA no T3 Code

Guia de referência rápida para operar o fluxo **PERA** (Skills interativas + Workflows duráveis + Perfis de Modelos) dentro do **T3 Code** (macOS, Windows e Linux).

---

## 1. Visão Geral — Como Tudo se Conecta

No dia a dia, você não precisa decorar nomes de workflows, schemas de JSON nem comandos `t3 workflow start`. Basta conversar em linguagem natural usando **`$pera-orquestrador`** como ponto único de entrada.

```mermaid
flowchart TD
    U["Você no Chat do T3 Code ($pera-orquestrador)"] --> C{"Classificação da Demanda"}

    C -->|"Nível 1: Trivial / 1-2 linhas"| N1["Checklist de Limiar: edição direta (exceção estrita) ou delegate_task via $pera-models (implementerSimple)"]
    C -->|"Nível 2: Pequena e clara, sem Issue"| N2["Workflow: nivel-2 (/plan + orchestratorSimple)"]
    C -->|"Nível 3 - Fase 1: Ideia/Feature sem Issue"| F1["Skill: $pera-fase-1 (grill-me -> Mini-PRD -> Issue)"]
    C -->|"Nível 3 - Fase 2: Issue sem Plano Técnico"| F2["Skill: $pera-fase-2 (/plan -> Plano Técnico no chat -> Comentário ou Sub-issues autossuficientes)"]
    C -->|"Nível 3 - Fase 3: Issue ou Sub-issue com Plano Técnico"| F3{"Plano indica TDD?"}
    C -->|"Review avulso no chat"| REV["Skill: $pera-review (P0/P1, Teto 1+1)"]

    F3 -->|"TDD: SIM"| F3T["Workflow: nivel-3-fase-3-tdd (3A Red -> Freeze -> 3B Green)"]
    F3 -->|"TDD: NÃO"| F3S["Workflow: nivel-3-fase-3-sem-tdd"]

    N2 --> NY["Aprovações humanas em Workflows -> Needs you"]
    F3T --> NY
    F3S --> NY
```

**Resumo da divisão de responsabilidades:**
- **Skills (`~/.agents/skills/`)**: guiam sessões **interativas** no chat (roteamento, entrevista de negócio `grill-me`, delegação por perfil e code review avulso).
- **Workflows (`~/.t3/workflows/`)**: executam pipelines **duráveis** em múltiplas etapas com checkpoints humanos (`Needs you`), isolamento opcional por `git worktree` e revisões independentes P0/P1.
- **Fonte única de modelos (`~/.t3/workflows/lib/models.ts`)**: define os 9 perfis canônicos usados tanto pelos workflows quanto pelas skills interativas.

---

## 2. Os 9 Perfis de Modelos (`models.ts`)

Todos os agentes (orquestradores, implementadores, revisores e navegador) leem os perfis definidos em `~/.t3/workflows/lib/models.ts` (`DEFAULT_RUNTIME_MODE = "auto"`).

### Tabela dos Perfis Ativos e Alternativas Comentadas

| Perfil | Papel | Padrão Ativo (`instanceId` / `model` / opção) | Alternativa OpenCode | Alternativa Codex | Alternativa Antigravity | Alternativa Claude |
|---|---|---|---|---|---|---|
| `orchestratorSimple` | Orquestração simples, Nível 2, roteamento e planejamentos leves | `codex` / `gpt-6.3-astra` (`reasoningEffort: "low"`) | *(em branco)* | *(ativo)* | `gemini-helium` (`thought_level: "high"`) | `claude-sonnet-5-6` (`effort: "medium"`) |
| `orchestratorGeneral` | Orquestração geral/complexa, Nível 3 Fase 1/2 e múltiplos blocos | `codex` / `gpt-6.3-astra` (`reasoningEffort: "medium"`) | *(em branco)* | *(ativo)* | `gemini-4-neon` (`thought_level: "medium"`) | `claude-opus-5-6` (`effort: "low"`) |
| `implementerSimple` | Tarefas simples e mecânicas (`tier: "simple"`) | `opencode` / `opencode/muse-ember-1.1-free` (`variant: "low"`) | *(ativo)* | `gpt-6-luna` (`reasoningEffort: "xhigh"`) | `gemini-helium` (`thought_level: "low"`) | `claude-haiku-5-5` (`effort: "medium"`) |
| `implementerGeneral` | Implementação padrão (`tier: "general"`) | `opencode` / `opencode/muse-ember-1.1-free` (`variant: "max"`) | *(ativo)* | `gpt-6-luna` (`reasoningEffort: "max"`) | `gemini-helium` (`thought_level: "low"`) | `claude-haiku-5-5` (`effort: "high"`) |
| `implementerCritical` | Tarefas complexas: banco, UTC, contratos (`tier: "critical"`) | `opencode` / `opencode/deepseek-v4.1-flash-free` (`variant: "max"`) | *(ativo)* | `gpt-6.3-astra` (`reasoningEffort: "low"`) | `gemini-helium` (`thought_level: "medium"`) | `claude-sonnet-5-6` (`effort: "low"`) |
| `readonlySimple` | Pesquisa/leitura e auditoria simples | `opencode` / `opencode/muse-ember-1.1-free` (`variant: "max"`) | *(ativo)* | `gpt-6.3-astra` (`reasoningEffort: "low"`) | `gemini-helium` (`thought_level: "medium"`) | `claude-sonnet-5-6` (`effort: "low"`) |
| `readonlyGeneral` | Investigação e review normal (`critical: false`) | `antigravity` / `gemini-4-neon` (`thought_level: "medium"`) | `opencode/deepseek-v4.1-flash-free` (`variant: "max"`) | `gpt-6.3-astra` (`reasoningEffort: "medium"`) | *(ativo)* | `claude-sonnet-5-6` (`effort: "medium"`) |
| `readonlyCritical` | Investigação e review de alto risco (`critical: true`) | `codex` / `gpt-6.3-astra` (`reasoningEffort: "high"`) | *(em branco)* | *(ativo)* | `gemini-4-neon` (`thought_level: "high"`) | `claude-opus-5-6` (`effort: "low"`) |
| `readonlyComputerUse` | Validação visual/UI em navegador (`hasUi: true`) | `codex` / `gpt-6.1-terra` (`reasoningEffort: "high"`) | *(em branco)* | *(ativo)* | `gemini-helium` (`thought_level: "medium"`) | `claude-sonnet-5-6` (`effort: "low"`) |

> **Como os workflows escolhem orquestrador, implementador e revisor:**
> - `selectOrchestrator(tier)` mapeia `"simple"` → `orchestratorSimple` (Nível 1/2 normal, roteamentos leves e planejamentos simples) e `"general"` (padrão) → `orchestratorGeneral` (Nível 3 Fase 1/2, coordenação complexa ou `nivel-2` com `critical: true`).
> - `selectImplementer(tier)` mapeia `"simple"` → `implementerSimple`, `"critical"` → `implementerCritical`, e `"general"` (padrão) → `implementerGeneral`.
> - `selectReviewer(critical)` mapeia `true` → `readonlyCritical` e `false` (padrão) → `readonlyGeneral`.

### Como trocar de assinatura / provider em 5 segundos (Hot-Reload)

O arquivo `~/.t3/workflows/lib/models.ts` já traz as opções alternativas comentadas logo abaixo de cada perfil ativo. Edições nele disparam **hot-reload automático** nos workflows (e valem imediatamente nas skills na próxima leitura):

1. Abra `~/.t3/workflows/lib/models.ts`.
2. Comente (`//`) o bloco atualmente ativo do perfil desejado.
3. Descomente a linha da assinatura alternativa (OpenCode, Antigravity, Codex ou Claude) e salve.

Exemplo trocando `implementerGeneral` do OpenCode para Antigravity:

```ts
  // 4. Implementador geral (tarefas normais)
  // implementerGeneral: {
  //   instanceId: "opencode",
  //   model: "opencode/muse-ember-1.1-free",
  //   options: [{ id: "variant", value: "max" }],
  // },
  implementerGeneral: { instanceId: "antigravity", model: "gemini-helium", options: [{ id: "thought_level", value: "low" }] },
  // implementerGeneral: { instanceId: "codex", model: "gpt-6-luna", options: [{ id: "reasoningEffort", value: "max" }] },
  // implementerGeneral: { instanceId: "claudeAgent", model: "claude-haiku-5-5", options: [{ id: "effort", value: "high" }] },
```

---

## 3. As 5 Skills (`~/.agents/skills/`)

### `$pera-orquestrador` — Roteador Único
- **O que faz:** classifica pedidos em linguagem natural (Nível 1, 2 ou 3 Fases 1/2/3), lê Issues/comentários via GitHub MCP para extrair metadados do Plano Técnico (`TDD`, `tier`, `critical`, `hasUi`, `executionOwner`, blocos `PARALLEL`/`SEQUENTIAL`) e aciona a skill (`$pera-fase-1`, `$pera-fase-2`, `$pera-models`, `$pera-review`) ou dispara o workflow certo via `t3_workflow` (ou `t3 workflow start` no terminal (`zsh`)). Sub-issues criadas na Fase 2 com Mini-PRD derivado + Plano Técnico vão **direto para a Fase 3** sem voltar à Fase 1 (e sub-issues legadas herdam contexto da Issue mãe via `issue_read`).
- **Limiar de Execução Direta vs Delegação (por risco e complexidade):** o orquestrador pode editar diretamente **em qualquer nível** (inclusive ajustes triviais dentro de Nível 2 ou 3) quando for uma edição pequena, óbvia e mecânica em 1–2 arquivos (ex.: atualizar status em `README`/`ROADMAP`/doc, typo, copy, link ou config simples), sem lógica de negócio, sem alteração de comportamento e sem impacto em testes/contratos. Já qualquer **implementação real de código** de Nível 2 ou Fase 3 (mesmo se o plano não disser literalmente "chame o implementador"), mudança com lógica/testes/schema/múltiplos arquivos ou **imprevisto de código/lógica/contrato** deve ser delegada ao workflow ou a `implementer*` via `$pera-models`.
- **Protocolo de Imprevistos:** diante de erro ou mudança inesperada de código/lógica, o orquestrador não "quebra o galho" implementando lógica no chat — primeiro diagnostica em modo somente leitura (`readonlySimple` / `readonlyGeneral`) e classifica o impacto: **desvio técnico local** (mesmo escopo/Critérios de Aceite → delega ao implementador/workflow; se fora de workflow, o próprio orquestrador decide se aciona `$pera-review` para contexto fresco ou se revisa o diff diretamente) ou **desvio estrutural** (muda escopo/arquitetura/regra de negócio → para, entra em `/plan`, alinha com o usuário, atualiza a Issue se Nível 3 e só então delega).
- **Quando usar:** sempre que quiser iniciar ou continuar qualquer tarefa sem precisar lembrar qual skill, workflow ou parâmetro passar.
- **Exemplos de prompt:**
  - `"$pera-orquestrador inicia a issue #142"`
  - `"$pera-orquestrador quero criar um filtro de categoria na página de corridas, ainda sem issue"`

### `$pera-fase-1` — Preparar Negócio (`grill-me` → Mini-PRD → Issue)
- **O que faz:** conduz entrevista de negócio (1 pergunta por vez via `grill-me`), compila um Mini-PRD enxuto (~40 linhas em 4 blocos: **Problema**, **Solução (User Stories)**, **Restrições**, **Critérios de Aceite**), avalia fatiamento se ficar grande e, somente após sua aprovação explícita, cria a(s) Issue(s) no GitHub via MCP.
- **Quando usar:** novas features, regras de negócio críticas, mudanças de banco ou migrações que ainda não têm Issue (também acionada automaticamente pelo `$pera-orquestrador`).
- **Exemplos de prompt:**
  - `"$pera-fase-1 quero adicionar suporte a calendário ICS com fuso horário por circuito"`
  - `"$pera-fase-1 vamos desenhar a regra de deduplicação do catálogo antes de abrir a issue"`

### `$pera-fase-2` — Plano Técnico e Verificação Proporcional (`/plan` + Somente Leitura)
- **O que faz:** opera explicitamente em **modo de planejamento (`/plan`)** (usando `orchestratorGeneral`, ou `orchestratorSimple` se a Issue for pequena/simples), lê o Mini-PRD da Issue via GitHub MCP e o `AGENTS.md`, explora apenas arquivos reais relevantes e scripts do `package.json` em modo estritamente somente leitura, apresenta o Plano Técnico enxuto direto no chat (incluindo `TDD: SIM/NÃO`, `recommendedProfile`, `criticalRisk`, `hasUi`, `executionOwner` e seção `## Execução: Paralelo vs Sequência`), itera até aprovação explícita e publica o plano no GitHub.
- **Contrato de Sub-issues Autossuficientes (quando há quebra na Fase 2):** antes de tocar no GitHub, apresenta no chat cada sub-issue já com seu **Mini-PRD derivado** + **Plano Técnico** + mapa `PARALLEL` vs `SEQUENTIAL`. Somente após aprovação explícita, cria cada sub-issue (`issue_write`) com o **Mini-PRD derivado autossuficiente** no corpo (`Sub-issue de #<MÃE>`, `Depende de`, e os 4 blocos adaptados à fatia), vincula à Issue mãe via `sub_issue_write`, publica o **Plano Técnico** como comentário único em cada sub-issue (`add_issue_comment`) e publica o índice consolidado com a ordem de execução na Issue mãe.
- **Quando usar:** quando uma Issue de Nível 3 já existe (com Mini-PRD) e ainda precisa de Plano Técnico antes da Fase 3.
- **Exemplos de prompt:**
  - `"$pera-fase-2 planeja a issue #142"`
  - `"$pera-fase-2 lê o Mini-PRD da issue #312 e propõe o plano técnico com blocos paralelos"`

### `$pera-models` — Seleção e Delegação de Perfis no Chat
- **O que faz:** garante que sessões interativas no T3 Code leiam `models.ts`, chamem `orchestrator_capabilities` e deleguem via `delegate_task` usando o `providerInstanceId`, `model` e `options` exatos (com `isolation: "worktree"` se houver risco de edição simultânea). Reforça o mesmo limiar de delegação: fora de Nível 1 trivial, ajustes pontuais fora de workflow e correções de imprevistos devem ser delegados para `implementer*`. Nunca troca de modelo silenciosamente em caso de falha/cota.
- **Quando usar:** em tarefas Nível 1 delegadas, imprevistos técnicos locais fora de workflow ou quando você estiver conduzindo manualmente subagentes no chat.
- **Exemplos de prompt:**
  - `"$pera-models delega esse ajuste de 2 linhas de texto no footer usando implementerSimple"`
  - `"$pera-models investiga em modo somente leitura onde a rota /api/news lê o banco usando readonlySimple"`

### `$pera-review` — Revisão Independente P0/P1 + Teto 1+1
- **O que faz:** roda um revisor independente somente leitura (`readonlyGeneral` ou `readonlyCritical`) em contexto limpo via `delegate_task` (`role: "review"`), avaliando apenas defeitos P0/P1 confirmados com `file`, `line` e `impact`, respeitando o teto 1+1 e **sem postar nada no GitHub** — entrega o veredito no chat.
- **Quando usar:** quando você fez alterações no chat ou manualmente (inclusive após correção de imprevisto fora de workflow) e quer uma segunda opinião rigorosa antes de commitar/abrir PR.
- **Exemplos de prompt:**
  - `"$pera-review revisa o diff atual contra staging para a issue #142 (rodada 1)"`
  - `"$pera-review faz uma revisão crítica (readonlyCritical) das mudanças da migration atual"`

---

## 4. Os 3 Workflows (`~/.t3/workflows/`)

### Resumo dos Workflows e Paradas Humanas (`Needs you`)

| Workflow | Entrada (Payload) | Fluxo Automatizado | Paradas Humanas (`Needs you`) |
|---|---|---|---|
| **`nivel-2`** | `project`, `task`, `useWorktree?`, `baseRef?`, `branchName?`, `tier?`, `critical?`, `hasUi?`, `maxReviewFixes?`, `autoApproveDelivery?`, `notifyThreadId?` | 1. Agente `plan` em `/plan` (`interactionMode: "plan"`, `selectOrchestrator(critical ? "general" : "simple")`)<br>2. Agente `implement` (`selectImplementer`) + `verify-workspace`<br>3. Se `hasUi: true`: `ui-check` (`readonlyComputerUse`)<br>4. Loop de convergência cirúrgica: `review-1` → ciclos `fix-N` + `review-(N+1)` (até `maxReviewFixes = 3` padrão)<br>5. Auto-aprovação da entrega se tudo OK + callback automático via `t3 thread send` para `notifyThreadId` | - **`escalate-level-3`** *(condicional: >2 dúvidas ou sinal estrutural)*<br>- **`approve-plan`**: aprovar plano curto antes de codar.<br>- **`review-limit-K`** *(condicional após 3 correções)*: `+1` ciclo, **enviar relatório ao orquestrador**, prosseguir ou abortar.<br>- **`approve-finish`** *(somente se `autoApproveDelivery: false` ou exceção/falha de UI)*. |
| **`nivel-3-fase-3-tdd`** | `project`, `issueUrl`, `useWorktree?`, `baseRef?`, `branchName?`, `tier?`, `critical?`, `block?`, `hasUi?`, `maxReviewFixes?`, `autoFreezeRedTests?`, `autoApproveDelivery?`, `notifyThreadId?` | 1. `read-issue` + comentários<br>2. **Fase 3A:** `red-tests` → loop `review-red-1` / `fix-red-N` / `review-red-(N+1)` (até `3x`) → auto-aprova e commita congelamento (`test: add red tests for #<N>`) se `APPROVED`<br>3. **Fase 3B (thread limpa):** `green-impl` com trava `TDD_IMMUTABILITY_LOCK`<br>4. Se `hasUi`: `ui-validation`<br>5. Loop `review-green-1` / `fix-green-N` / `review-green-(N+1)` conferindo `git diff <frozenSha>` (`requireFrozenTestsUntouched: true`)<br>6. Auto-aprovação da entrega se tudo OK + callback automático via `t3 thread send` para `notifyThreadId` | - **`review-red-limit-K`** *(condicional na 3A após 3 correções)*: `+1` ciclo, **enviar relatório ao orquestrador**, prosseguir ou abortar.<br>- **`freeze-red-tests`** *(somente se `autoFreezeRedTests: false` ou achados pendentes)*.<br>- **`tdd-escape-hatch`** / **`tdd-escape-hatch-fix-N`** *(condicional na 3B)*.<br>- **`review-green-limit-K`** *(condicional na 3B após 3 correções)*: `+1` ciclo, **enviar relatório ao orquestrador**, prosseguir ou abortar.<br>- **`approve-delivery`** *(somente se `autoApproveDelivery: false`, escape hatch, falha de UI ou achados pendentes)*. |
| **`nivel-3-fase-3-sem-tdd`** | `project`, `issueUrl`, `useWorktree?`, `baseRef?`, `branchName?`, `tier?`, `critical?`, `block?`, `hasUi?`, `maxReviewFixes?`, `autoApproveDelivery?`, `notifyThreadId?` | 1. `read-issue` + comentários<br>2. `implement` + `verify-workspace`<br>3. Se `hasUi`: `ui-validation`<br>4. Loop de convergência cirúrgica: `review-1` → ciclos `fix-N` + `review-(N+1)` (até `maxReviewFixes = 3` padrão)<br>5. Auto-aprovação da entrega se tudo OK + callback automático via `t3 thread send` para `notifyThreadId` | - **`review-limit-K`** *(condicional após 3 correções)*: `+1` ciclo, **enviar relatório ao orquestrador**, prosseguir ou abortar.<br>- **`approve-delivery`** *(somente se `autoApproveDelivery: false`, falha de UI ou achados pendentes)*. |

### `useWorktree`: `true` (padrão) vs `false`
- **`useWorktree: true` (padrão):** o workflow cria um `git worktree` isolado a partir de `baseRef` (padrão `"staging"`) em `~/.t3/worktrees/` *(após configurar `Settings → Worktrees → Worktree location`; antes disso usa o padrão `~/.t3/worktrees`)*. Todas as etapas seguintes (implementação, UI check, reviews e fixes) reutilizam exatamente esse mesmo `worktreePath` e `branch` via `existing_worktree`. **Vantagem:** sua pasta principal fica intacta e você pode rodar vários blocos em paralelo.
- **`useWorktree: false`:** o workflow opera direto na raiz do repositório (`{ type: "root" }`, ou com `branch` se `baseRef` for passado). **Atenção:** **nunca** dispare 2 ou mais blocos em paralelo com `useWorktree: false` na mesma pasta para evitar conflitos de arquivo e Git.

### Blocos Paralelos vs Sequenciais
No Plano Técnico da Fase 2 (`$pera-fase-2`), blocos independentes vêm marcados com `executionMode`:
- **Blocos `PARALLEL` desbloqueados** (sem `dependsOn` pendente): podem ser disparados ao mesmo tempo com `useWorktree: true`, informando `block: "<id>"` e chaves únicas (ex.: `issue-142-f3-b1`, `issue-142-f3-b2`).
- **Blocos `SEQUENTIAL`:** dispare **apenas** o próximo bloco sem dependência pendente; os demais aguardam sua conclusão antes de iniciar.

### Regras de Tarefa Crítica, Review e Loop de Convergência Cirúrgica (`maxReviewFixes = 3`)
- **Sem postagem automática no GitHub:** todo agente revisor (nos workflows e na skill `$pera-review`) roda com `READONLY_GUARDRAILS` — é proibido editar código, alterar estado do Git ou postar reviews/comentários no GitHub.
- **Tarefa crítica (`critical: true`):** eleva o revisor de `readonlyGeneral` para `readonlyCritical` (`selectReviewer(true)`). Se o plano ou você também definir `tier: "critical"`, a implementação usa `implementerCritical`.
- **Foco P0/P1 e Evidência:** apenas achados P0/P1 com classificação `confirmed` (citando `file`, `line` e `impact`) — ou `frozenTestsUntouched: false` na Fase 3B TDD — geram bloqueio. Hipóteses (`hypothesis`) e P2/P3/nits nunca bloqueiam.
- **Loop de convergência cirúrgica (`maxReviewFixes`):**
  - **Rodada 1:** auditoria completa do diff contra os critérios P0/P1.
  - **Ciclos `fix-N` → `review-(N+1)` (Rodadas 2+):** o implementador corrige apenas os achados `confirmed` pendentes e o revisor executa **Checagem Cirúrgica** verificando exclusivamente se aqueles achados foram corrigidos sem regressão óbvia (proibido caçar novos problemas ou reabrir decisões já aceitas).
  - **Orçamento e gate humano (`review_limit`):** o limite padrão é `maxReviewFixes = 3` correções (inteiro clamped entre `1` e `10`). Ao esgotar as 3 correções ainda com bloqueio confirmado, o workflow abre um gate humano em **Needs you** com 4 opções: `retry-one-more` (`+1` ciclo), `escalate-orchestrator` (envia relatório estruturado à thread do orquestrador para avaliar aumento de `tier`/modelos ou revisão de plano), `proceed-anyway` ou `abort`.
- **Auto-aprovação e callback automático ao orquestrador:**
  - `autoFreezeRedTests` (TDD, padrão `true`) e `autoApproveDelivery` (padrão `true`) pulam as aprovações manuais de congelamento 3A e entrega final quando o revisor retornar `APPROVED` sem bloqueios P0/P1 confirmados, sem violação de testes congelados/rota de fuga e com UI aprovada (se `hasUi: true`). Em qualquer exceção — ou passando `false` — o gate em **Needs you** continua sendo exibido.
  - Passando `notifyThreadId` (o `parentThreadId` da thread do orquestrador), o workflow dispara automaticamente `t3 thread send` ao concluir (`[WORKFLOW COMPLETED ...]`) ou ao escalar (`[WORKFLOW ESCALATION ...]`), acordando o orquestrador para continuar o fluxo.
- **Normalização automática de branch (`branchName`):** o step `verify-workspace` garante que branches de worktree (ou quando `branchName` é informado) sigam prefixos convencionais (`feat/`, `feature/`, `fix/`, `docs/`, `refactor/`, `chore/`, `test/`, `hotfix/`) sem nunca renomear branches protegidas (`main`/`staging`).

---

## 5. Guia Prático por Cenário ("Quero fazer X, o que eu digito?")

| Cenário | O que digitar no chat do T3 Code | O que acontece nos bastidores |
|---|---|---|
| **Ajuste rápido (Nível 1)** | `"$pera-orquestrador corrige o typo 'Catálogo' no título da navbar"` | Não dispara workflow. Checa o **Checklist de Limiar (por risco/complexidade)**: executa diretamente em ajuste trivial/mecânico (1–2 arquivos, sem lógica nem impacto em testes/contratos); caso contrário, delega para `implementerSimple` via `$pera-models` ou reclassifica para Nível 2 / Fase 3. |
| **Tarefa pequena e clara sem Issue (Nível 2)** | `"$pera-orquestrador adiciona o script 'typecheck' no package.json e valida"` | Dispara o workflow `nivel-2` (o step `plan` já roda em `/plan` com `orchestratorSimple`; se planejar direto no chat, use `/plan` e delegue o código via `$pera-models`). Você aprova o plano curto e a entrega em **Needs you**. |
| **Feature nova do zero até entrega (Nível 3 completo)** | 1. `"$pera-orquestrador quero criar busca por piloto na página de eventos"`<br>2. *(após criar a Issue #N)* `"$pera-orquestrador planeja a issue #N"`<br>3. *(após aprovar plano no chat)* `"$pera-orquestrador executa a issue #N"` | 1. Roda `$pera-fase-1` (`grill-me` → Mini-PRD → cria Issue) com `orchestratorGeneral`.<br>2. Roda `$pera-fase-2` em modo `/plan` no chat (`orchestratorGeneral`) e posta o Plano Técnico aprovado na Issue (ou cria sub-issues autossuficientes vinculadas à mãe).<br>3. Lê o plano da Issue e dispara `nivel-3-fase-3-tdd` ou `nivel-3-fase-3-sem-tdd`. |
| **Executar sub-issue criada na Fase 2** | `"$pera-orquestrador executa a sub-issue #145"` | Lê o Mini-PRD derivado no corpo + Plano Técnico no comentário (ou herda contexto da mãe via `issue_read` se for legada) e dispara direto `nivel-3-fase-3-tdd` ou `nivel-3-fase-3-sem-tdd` **sem voltar para a Fase 1**. |
| **Rodar blocos em paralelo (Fase 3)** | `"$pera-orquestrador dispara em paralelo os blocos B1 e B2 da issue #142"` | Inicia 2 runs com `useWorktree: true`, `block: "B1"` e `block: "B2"` e chaves distintas (`issue-142-f3-b1`, `issue-142-f3-b2`). |
| **Pedir review avulso antes de commitar** | `"$pera-review revisa minhas alterações atuais contra staging"` | Dispara revisor read-only (`readonlyGeneral` ou `readonlyCritical` se pedir revisão crítica) e traz achados P0/P1 no chat sem postar no GitHub. |
| **Bateu cota de 5h num provider** | *(Sem prompt especial — edite o arquivo)* | Abra `~/.t3/workflows/lib/models.ts`, comente o bloco do provider sem cota, descomente a alternativa (ex.: OpenCode ↔ Antigravity ↔ Codex ↔ Claude) e salve. O hot-reload aplica nos workflows imediatamente. |

---

## 6. Onde Fica Cada Arquivo no PC

| Finalidade | Caminho exato |
|---|---|
| **Fonte única dos 9 perfis de modelos (hot-reload)** | `~/.t3/workflows/lib/models.ts` |
| **Guardrails, regras P0/P1, TDD lock e helpers Git** | `~/.t3/workflows/lib/prompts.ts` |
| **Workflows duráveis PERA (ativos)** | `~/.t3/workflows/nivel-2.ts`<br>`~/.t3/workflows/nivel-3-fase-3-tdd.ts`<br>`~/.t3/workflows/nivel-3-fase-3-sem-tdd.ts` |
| **Este guia prático** | `~/.t3/GUIA-PERA-T3CODE.md` |
| **Worktrees isolados criados pelos workflows** | `~/.t3/worktrees` *(ou o caminho configurado em `Settings → Worktrees → Worktree location`)* |
| **Skills compartilhadas (`$pera-*`)** | `~/.agents/skills/pera-orquestrador/SKILL.md`<br>`~/.agents/skills/pera-fase-1/SKILL.md`<br>`~/.agents/skills/pera-fase-2/SKILL.md`<br>`~/.agents/skills/pera-models/SKILL.md`<br>`~/.agents/skills/pera-review/SKILL.md` |
| **Registro das skills no Antigravity** | `~/.gemini/config/skills.json` |
| **Instruções globais do Codex e Gemini (apontam para as skills e `models.ts`)** | `~/.codex/AGENTS.md`<br>`~/.gemini/GEMINI.md` |
