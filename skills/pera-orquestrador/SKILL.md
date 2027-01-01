---
name: pera-orquestrador
description: Use as the single natural-language entry point in Orca or T3 Code chats to classify a request (Level 1, Level 2, or Level 3 Phases 1/2/3), inspect tracker items/plans when needed (GitHub Issues, Linear or local Markdown in docs/pera/), and route to the right PERA skill (`pera-fase-1`, `pera-fase-2`, `pera-models`, `pera-review`), Orca orchestration flow (Bot `pera` + Items + `orca orchestration` + `pera-git-guard.mjs`), or durable T3 workflow (`nivel-2`, `nivel-3-fase-3-tdd`, `nivel-3-fase-3-sem-tdd`). Do NOT use inside durable workflows or when the user already explicitly invoked a specific lower-level skill like `pera-review`.
---

# PERA Orquestrador — Roteador Único (Orca + T3 Code)

Ponto único de entrada em linguagem natural no **Orca** (Bot `pera` ou chat) e no **T3 Code**. Classifica a demanda do usuário, infere os parâmetros reais do projeto e do tracker e conduz a skill, a orquestração Orca ou o workflow T3 exato sem exigir comandos manuais.

### Rastreamento e branch base (agnósticos de stack)

1. **O `AGENTS.md` (e o `CONTRIBUTING.md`, se existir) define primeiro:** onde ficam PRDs, planos e tarefas (GitHub Issues, Linear, Markdown local em `docs/pera/` etc.) e qual é a branch base.
2. **Auto-detecção leve sem etapa extra:** se não houver Git nem tracker configurado (ex.: pasta local/OneDrive), use automaticamente o **modo local** em `docs/pera/` com **criação preguiçosa** (criar arquivos apenas em Nível 3 quando houver Mini-PRD/Plano para salvar; Nível 1/2 não criam arquivos extras). Com Git + tracker identificável (ex.: remoto GitHub ou Linear no contexto), use esse tracker.
3. **Pergunte ao usuário somente quando houver ambiguidade real** (ex.: tracker configurado mas inacessível, ou dois trackers possíveis sem regra no `AGENTS.md`).
4. **Branch base:** só se aplica quando o projeto usa Git. Consulte `AGENTS.md`/`CONTRIBUTING.md`; se ausente, use `main` ou a branch padrão do repositório. Sem Git, pule worktree/branch e trabalhe no diretório do projeto.

## 1. Matriz de Roteamento

| Intenção / Demanda | Ação |
|---|---|
| **Nível 1 (trivial / visual / ajuste óbvio de 1–2 linhas)** | **Não dispare workflow.** Aplique o **Checklist de Limiar (Seção 1A)** antes de editar: execute diretamente se for ajuste trivial/mecânico sem lógica/testes; caso contrário, delegue via **`pera-models`** usando `implementerSimple` (ou reclassifique para Nível 2 / Fase 3). |
| **Nível 2 (pequena e clara, sem dúvida de regra de negócio, sem Issue)** | Dispare o workflow **`nivel-2`** (o step `plan` já roda em `interactionMode: "plan"` com `orchestratorSimple`, elevando para `orchestratorGeneral` se `critical: true`). Caso o usuário faça um planejamento Nível 2 direto no chat, deve operar em **modo de planejamento (`/plan`)** e delegar a implementação via `pera-models`. |
| **Nível 3 — Fase 1 (ideia nova / feature / migração / regra crítica sem registro no tracker)** | Siga diretamente a skill **`pera-fase-1`** (`grill-me` → Mini-PRD → aprovação → criação no tracker do projeto ou em `docs/pera/`), conduzida com **`orchestratorGeneral`**. Não dispare workflow. |
| **Nível 3 — Fase 2 (registro existe, ainda sem Plano Técnico aprovado)** | Opere em **modo de planejamento (`/plan`)** e siga diretamente a skill **`pera-fase-2`** (leitura no tracker → exploração somente leitura → Plano Técnico no chat → aprovação explícita → publicação no tracker ou em `docs/pera/`, incluindo sub-itens autossuficientes), usando **`orchestratorGeneral`** (ou `orchestratorSimple` se for pequeno/simples). Não dispare workflow. |
| **Nível 3 — Fase 3 (registro ou sub-item vindo da Fase 2 já tem Plano Técnico aprovado)** | Leia o registro (e o pai, se for sub-item legado) e comentários no tracker, extraia metadados do plano e dispare **`nivel-3-fase-3-tdd`** (se `TDD: SIM`) ou **`nivel-3-fase-3-sem-tdd`** (se `TDD: NÃO`). |
| **Review isolado em chat interativo** | Siga a skill **`pera-review`** (apenas relata os achados P0/P1, sem iniciar correções). |
| **Pesquisa web ampla, extensa ou exploratória (opcional, mesmo com objetivo definido)** | Delegue via **`pera-models`** para **`readonlyResearch`** (exclusivo `antigravity` / `gemini-helium` `high`, somente leitura; priorize fontes primárias, confronte fontes, inclua links e separe inferências). Avalie esforço de descoberta, volume e diversidade das fontes antes de delegar (sem limites numéricos rígidos): consultas pontuais, doc oficial específica ou localizar poucos sites oficiais ficam em `readonlySimple`; dezenas de fontes, fóruns, reviews comparativos, artigos científicos ou múltiplas fontes desconhecidas vão direto para `readonlyResearch`. Se uma consulta simples crescer, escale preservando resultados já obtidos. Sem etapa obrigatória ou troca silenciosa. |

*(Se o usuário pedir "inicia a issue #N" ou o item do tracker sem dizer a fase: leia o registro e seus comentários primeiro. Se não houver Plano Técnico publicado, roteie para **Fase 2** em `/plan`; se já houver Plano Técnico publicado — inclusive em sub-item vindo da Fase 2 —, roteie direto para **Fase 3**.)*

### Sub-itens vindos da Fase 2 (Anti-regressão para Fase 1)
- Se o registro for um **sub-item** (ex.: `Sub-issue de #<MÃE>` no GitHub ou `Sub-item de <PAI>` em `docs/pera/`) que já contém **Mini-PRD derivado no corpo** + **Plano Técnico aprovado**, roteie **direto para a Fase 3** — **NUNCA** mande voltar para a Fase 1 (`pera-fase-1`).
- **Fallback para sub-itens legados** (que tenham apenas o Plano Técnico no corpo/comentário e referenciem o pai): leia também o item pai no tracker (GitHub MCP `issue_read`/`gh` ou arquivo em `docs/pera/`) para herdar o Mini-PRD e o contexto de negócio em vez de mandar refazer `grill-me` na Fase 1 (ofereça ao usuário completar o corpo ou prosseguir direto para a Fase 3).

### Regras de Modo de Planejamento (`/plan`) e Seleção de Orquestrador
- **Modo de planejamento (`/plan`):** obrigatório na **Fase 2 do Nível 3** (`pera-fase-2`), no **planejamento de Nível 2** (automático via `interactionMode: "plan"` no workflow `nivel-2`, ou explícito com `/plan` quando planejado direto no chat) e em **desvios estruturais** do Protocolo de Imprevisto.
- **Critério de escolha do orquestrador (`orchestratorSimple` vs `orchestratorGeneral`):**
  - **`orchestratorSimple`:** tarefas Nível 1/2, roteamentos leves, planejamentos simples ou demandas pequenas/simples.
  - **`orchestratorGeneral`:** Nível 3 Fase 1 (`pera-fase-1`) e Fase 2 (`pera-fase-2`), coordenação de múltiplos blocos e planejamentos/tarefas complexas (`critical: true`).

---

## 1A. Limiar de Execução Direta vs Delegação (Avaliar ANTES de editar qualquer arquivo)

### Checklist de Limiar (por risco e complexidade)
- **Quando o orquestrador PODE editar diretamente (em qualquer nível, inclusive ajustes triviais dentro de Nível 2 ou 3):**
  - Edição pequena, óbvia e mecânica em **1–2 arquivos** e **poucas linhas** (ex.: atualizar status em `README`/`ROADMAP`/doc de "em andamento" para "concluído", typo, texto/copy, link ou ajuste trivial de config), **sem lógica de negócio**, **sem alteração de comportamento** e **sem impacto em testes/contratos** *(economiza cota de cold-start de subagente)*.
- **Quando o orquestrador DEVE delegar (workflow ou `delegate_task` com `implementer*`):**
  - Qualquer **implementação real de código** de Nível 2 ou Nível 3 (Fase 3) — **mesmo que o Plano Técnico não escreva literalmente "chame o implementador"** (o padrão da Fase 3 continua sendo o workflow `nivel-3-fase-3-tdd` / `nivel-3-fase-3-sem-tdd`, ou `implementer*` via `$pera-models` em ajuste pontual fora de workflow).
  - Qualquer mudança que envolva **lógica de negócio, alteração de comportamento, testes, schema/banco ou múltiplos arquivos**.
  - Qualquer **imprevisto de código/lógica/contrato** durante ou após a implementação.

### Protocolo de Imprevisto ou Mudança de Plano
Ao surgir erro, divergência ou falha inesperada de código/lógica durante ou após uma execução (não "quebre o galho" implementando lógica na thread do orquestrador):
1. **Passo 1 (Somente Leitura):** diagnostique a causa raiz em modo somente leitura (direto ou delegando `readonlySimple` / `readonlyGeneral` via `pera-models`).
2. **Passo 2 (Classificar o impacto):**
   - **Desvio técnico local** *(mesmo escopo e mesmos Critérios de Aceite)*: registre o ajuste e **delegue** a correção ao implementador adequado (`delegate_task` com `implementer*` via `$pera-models`, ou novo run/bloco do workflow). Se a correção ocorrer fora de workflow, o próprio orquestrador **avalia se vale acionar `$pera-review`** (recomendado quando houver lógica de negócio, risco de regressão, schema/dados, testes ou diff não trivial que se beneficie de contexto fresco) ou se **ele mesmo revisa** o diff diretamente por ser uma correção pequena e óbvia.
   - **Desvio estrutural** *(muda escopo, arquitetura, regra de negócio ou Critério de Aceite)*: **pare** a implementação, entre em `/plan`, alinhe o ajuste de plano com o usuário, atualize a Issue (se Nível 3) após aprovação explícita e **só então** delegue ao implementador/workflow.

---

## 2. Coleta de Contexto e Extração de Parâmetros

1. **`project`:** use o caminho absoluto da raiz do projeto atual (`git rev-parse --show-toplevel` quando houver Git; senão, a pasta do projeto em uso, no formato nativo do sistema operacional atual).
2. **Rastreamento (Issue/Linear/`docs/pera/`):** siga a regra de rastreamento acima (`AGENTS.md`/`CONTRIBUTING.md` → auto-detecção → `docs/pera/` local com criação preguiçosa em Nível 3).
   - **`issueUrl` (quando o tracker for GitHub e o usuário passar apenas `#N` ou `N`):** descubra `owner/repo` via `git remote get-url origin` e monte `https://github.com/<owner>/<repo>/issues/<N>`. Leia a Issue e seus comentários usando o **GitHub MCP** (`issue_read` — use `gh` apenas como fallback se o MCP não estiver disponível).
   - **Tracker Linear:** leia o item e comentários pela integração/MCP disponível no contexto.
   - **Modo local (`docs/pera/`):** leia o Mini-PRD/Plano no Markdown correspondente (criado sob demanda em Nível 3).
   - Se o registro for um **sub-item** que já traga Mini-PRD derivado no corpo e Plano Técnico aprovado, siga direto para a Fase 3 (nunca volte para a Fase 1). Se for **legado** sem Mini-PRD derivado, leia também o item pai para herdar o contexto de negócio sem retornar à Fase 1.
3. **`baseRef` e `branchName` (apenas quando o projeto usa Git):** verifique o `AGENTS.md` e o `CONTRIBUTING.md` (quando existir) do projeto e as branches remotas. Se o usuário não especificar, use a branch base definida nesses arquivos ou, na ausência, `main`/a branch padrão do repositório. Para `branchName`, extraia o valor do Plano Técnico (ou derive seguindo os prefixos do `CONTRIBUTING.md`, ex.: `fix/...`, `feat/...`, `docs/...`, `refactor/...`, `chore/...`, `test/...`, `hotfix/...`, em inglês e sem prefixos de ferramenta como `codex/`, `t3/` ou `orca/`).
4. **Extração do Plano Técnico (Fase 3):** leia o Plano Técnico mais recente da Fase 2 e extraia:
   - **`TDD: SIM` vs `TDD: NÃO`** → escolhe `nivel-3-fase-3-tdd` ou `nivel-3-fase-3-sem-tdd`.
   - **`recommendedProfile` → `tier`:** mapeie `implementerSimple` → `"simple"`, `implementerGeneral` → `"general"`, `implementerCritical` → `"critical"` (default `"general"`).
   - **`criticalRisk`** → `critical: true | false` (default `false`).
   - **`hasUi`** → `hasUi: true | false` (default `false`).
   - **`branchName`** → nome convencional da branch (quando presente no plano; caso contrário, derive do tipo/título do item seguindo `CONTRIBUTING.md`).
   - **`executionOwner`** (quando presente): confirma que a execução da Fase 3 pertence ao workflow ou `implementer*`, nunca à thread do orquestrador.
   - **Seção `Execução: Paralelo vs Sequência` (blocos):**
     - **Blocos `PARALLEL` desbloqueados** (sem dependências pendentes): em projetos com Git, podem ser disparados em paralelo com `useWorktree: true`, `block: "<id>"` e `--key` distintos por bloco (ex.: `issue-142-f3-b1`, `issue-142-f3-b2`).
     - **Blocos `SEQUENTIAL`:** dispare **apenas** o próximo bloco sem dependência pendente e informe quais blocos aguardam sua conclusão.
     - **Restrição de `useWorktree: false`:** `useWorktree`/`verify-workspace` só se aplicam a projetos com Git. Se o usuário pedir explicitamente sem worktree (`useWorktree: false`) ou se o projeto não usar Git, respeite — **mas nunca dispare 2+ blocos em paralelo** na mesma pasta (alerte o usuário e dispare apenas 1 bloco por vez ou peça para manter `useWorktree: true`).
5. **Overrides do usuário têm prioridade:** qualquer parâmetro explicitado no prompt (ex.: *"sem worktree"*, *"com UI"*, *"crítico"*, *"bloco 2"*, *"base main"*) sobrescreve o inferido do plano.

---

## 3. Regra de Confirmação vs Disparo Direto

Sempre exiba um **resumo compacto (3–5 linhas)** com: `workflow`, `issueUrl` (ou `task`), `tier`, `critical`, `hasUi`, `useWorktree`, `baseRef` e `block(s)`.

- **Dispare diretamente** quando o pedido for inequívoco (fase clara, plano da Fase 2 presente e legível para Fase 3, `baseRef` clara, e 1 único run ou blocos explicitamente pedidos).
- **Peça confirmação rápida (1 turno) antes de disparar** apenas quando houver ambiguidade material:
  - Usuário pediu Fase 3 mas a Issue ainda não tem Plano Técnico da Fase 2 (oferecer rodar `pera-fase-2` primeiro);
  - Plano da Fase 2 não deixa claro `TDD: SIM/NÃO` ou há conflito de `baseRef`;
  - Múltiplos blocos `PARALLEL` prontos e o usuário não indicou se quer disparar todos simultaneamente ou um bloco específico;
  - Usuário pediu `useWorktree: false` com múltiplos blocos paralelos.

---

## 4. Execução por Ambiente (Orca vs T3 Code)

### 4A. No Orca (Bot `pera` ou Chat com `orca` CLI)

No Orca não há workflows em TypeScript/Effect — a orquestração usa **Items + Needs you** (quando rodando como Bot `pera`), **`orca orchestration`** (`worker-start`, `send`, `run-create`, `task-create --deps`), **`~/.agents/pera/bin/pera-model.mjs`** e, quando o projeto usa Git, **`~/.agents/pera/bin/pera-git-guard.mjs`**.

**Regra de propriedade Git/GitHub (estrita, quando o projeto usa Git):**
- O **coordenador / Bot `pera`** é o único dono de `orca worktree create --base-branch <baseBranch>` (base definida no `AGENTS.md`/`CONTRIBUTING.md` ou `main`/padrão), normalização de branch (`pera-git-guard.mjs verify-workspace`), congelamento TDD (`pera-git-guard.mjs freeze-red`), auditoria de imutabilidade (`pera-git-guard.mjs check-frozen`), commit final, `git push` e abertura de PR (somente após autorização explícita).
- **Workers implementadores** são proibidos de criar/trocar branch, fazer commit, push ou abrir PR — eles editam código/testes no workspace preparado e rodam as validações reais definidas pelo projeto (ex.: testes, lint, typecheck, build, `pytest`, dry-run ou checagem de saída). Isso também garante compatibilidade total com `opencode` (que exige worktree existente para `--model`).
- **Sem Git:** não há worktree/branch/verify-workspace; o coordenador prepara o diretório do projeto e os workers editam/validam ali.

**Validação de interface/saída (`hasUi: true`):** use o método definido no `AGENTS.md` do projeto (ex.: navegador, app desktop, build de engine, inspeção de artefato gerado ou dry-run). Autenticação remota e subida de servidor local seguem exclusivamente o `AGENTS.md` do projeto; não há helpers globais de servidor/auth no kit.

**Revisão no Orca (Nível 2 e fases de execução do Nível 3)**

Inclua no brief do revisor somente leitura as regras de `pera-review`. Para cada P0/P1 confirmado, peça arquivo, linha, severidade, defeito, impacto, causa raiz quando comprovada, recomendação breve sem código e como validar com o resultado esperado. O implementador pode escolher outra solução válida.

Por fase, faça uma revisão completa e até 3 ciclos de correção e revisão cirúrgica por padrão. Reavalie só os achados confirmados pendentes da rodada anterior e eventuais regressões óbvias da correção. Encerre quando resolvidos. Devolva pendências ao implementador enquanto houver tentativas. Se persistirem após a última checagem, peça decisão humana em `Needs you`.

**Passo a passo resumido no Orca:**
1. **Resolva os perfis** via `node ~/.agents/pera/bin/pera-model.mjs get <perfil> --json` (no Windows PowerShell, use `node "$env:USERPROFILE\.agents\pera\bin\pera-model.mjs" get <perfil> --json`, pois o `node.exe` não expande `~`; omita `--effort` se `null`).
2. **Crie o Item** (se Bot): `orca bot item add --title '<resumo>' --done-means '...'`.
3. **Nível 2:** planejamento curto read-only → se >2 dúvidas/risco estrutural, escale em `Needs you` para Nível 3; senão peça aprovação do plano (`Needs you` no Bot ou confirmação no chat) → se houver Git, crie worktree + `verify-workspace` → dispare `implementer*` (`--item <n>` se Bot) → se `hasUi`, dispare `readonlyComputerUse` usando o método de validação de interface/saída definido pelo projeto (em projeto web, `orca browser` em modo somente leitura; autenticação/subida de servidor conforme `AGENTS.md`) → revisão completa + até 3 ciclos por padrão de correção pelo implementador e revisão cirúrgica P0/P1 (`readonlyGeneral`/`readonlyCritical`, via `orca orchestration send`), parando quando resolvidos e pedindo decisão humana em `Needs you` se restarem pendências após a terceira correção reavaliada.
4. **Nível 3 Fase 3 TDD (`TDD: SIM`):** se houver Git, crie worktree + `verify-workspace` → **Fase 3A Red** (`implementer*`, só testes) → review 3A (`readonly*`) → `pera-git-guard.mjs freeze-red` (salve `frozenSha` no comentário do Item) → **Fase 3B Green em NOVO worker limpo** (`TDD_IMMUTABILITY_LOCK` + `frozenSha`; se rota de fuga, pause em `Needs you`) → `pera-git-guard.mjs check-frozen` → se `hasUi`, validação definida pelo projeto com `readonlyComputerUse` → loop de revisão 3B P0/P1 (máx. 3 correções).
5. **Nível 3 Fase 3 Sem TDD (`TDD: NÃO`):** se houver Git, crie worktree + `verify-workspace` → `implementer*` (implementação enxuta sem testes unitários desnecessários) → se `hasUi`, validação definida pelo projeto com `readonlyComputerUse` → loop de revisão P0/P1 (máx. 3 correções).
6. **Blocos `PARALLEL` vs `SEQUENTIAL`:** use `orca orchestration run-create` e, em projetos com Git, crie 1 worktree dedicado por bloco paralelo antes de lançar os workers simultaneamente. Sem Git, rode blocos em sequência.

*(Leia o [guia unificado PERA](../../GUIA-PERA.md); após instalar, ele fica em `~/.agents/pera/GUIA-PERA.md`. O protocolo do Bot está em `~/.agents/pera/BOT-SOUL.md`.)*

---

### 4B. Como Disparar Workflows no T3 Code (preservado intacto)

### Payloads exatos aceitos
- **`nivel-2`**: `{ project, task, useWorktree?, baseRef?, branchName?, tier?, critical?, hasUi?, maxReviewFixes?, autoApproveDelivery?, notifyThreadId? }`
- **`nivel-3-fase-3-tdd`**: `{ project, issueUrl, useWorktree?, baseRef?, branchName?, tier?, critical?, block?, hasUi?, maxReviewFixes?, autoFreezeRedTests?, autoApproveDelivery?, notifyThreadId? }`
- **`nivel-3-fase-3-sem-tdd`**: `{ project, issueUrl, useWorktree?, baseRef?, branchName?, tier?, critical?, block?, hasUi?, maxReviewFixes?, autoApproveDelivery?, notifyThreadId? }`

**Defaults e callback automático:**
- **`branchName`:** passe sempre que definido no plano ou inferido da tarefa/Issue seguindo o `CONTRIBUTING.md`. O step `verify-workspace` normaliza/renomeia automaticamente a branch do worktree (`git branch -m`) caso ela esteja sem prefixo convencional ou com prefixo de ferramenta.
- **`notifyThreadId`:** sempre que possível, obtenha o `parentThreadId` atual via `orchestrator_capabilities` e passe em `notifyThreadId` no payload. Assim, ao concluir com sucesso (`[WORKFLOW COMPLETED ...]`) ou quando o usuário escolher enviar relatório no limite de 3 correções (`[WORKFLOW ESCALATION ...]`), o workflow acorda esta thread automaticamente via `t3 thread send`.
- **`autoApproveDelivery` (default `true`)** e **`autoFreezeRedTests` (TDD, default `true`):** aprovam automaticamente o congelamento 3A e a entrega final quando a revisão retornar `APPROVED` sem bloqueio P0/P1 confirmado (e sem violação de testes congelados / rota de fuga / falha de UI). Só passe `false` se o usuário pedir aprovação manual explícita.
- **`maxReviewFixes` (default `3`):** após 3 ciclos de correção + revisão com achados P0/P1 pendentes, o workflow pergunta ao usuário se deseja `+1` tentativa (`retry-one-more`), **enviar relatório ao orquestrador (`escalate-orchestrator`)**, prosseguir mesmo assim ou abortar.

### Via CLI `t3 workflow start` (ou MCP `t3_workflow` se disponível)
`--key` é obrigatório e `--input` aceita apenas JSON inline:

**macOS / Linux (`zsh` / `bash`):**
```bash
t3 workflow start nivel-3-fase-3-tdd \
  --key "issue-142-f3" \
  --input '{"project":"/Users/seu-usuario/Developer/repo","issueUrl":"https://github.com/owner/repo/issues/142","tier":"general","critical":false,"hasUi":false,"useWorktree":true,"baseRef":"main","maxReviewFixes":3,"autoFreezeRedTests":true,"autoApproveDelivery":true,"notifyThreadId":"<parentThreadId>"}' \
  --json
```

**Windows (PowerShell 7 `pwsh.exe`):**
```powershell
$payload = @{
  project             = "D:\caminho\absoluto\do\repo"
  issueUrl            = "https://github.com/owner/repo/issues/142"
  tier                = "general"
  critical            = $false
  hasUi               = $false
  useWorktree         = $true
  baseRef             = "main"
  maxReviewFixes      = 3
  autoFreezeRedTests  = $true
  autoApproveDelivery = $true
  notifyThreadId      = "<parentThreadId>"
} | ConvertTo-Json -Compress

t3 workflow start nivel-3-fase-3-tdd --key "issue-142-f3" --input $payload --json
```

*(Para re-executar uma tentativa nova após um run antigo concluído/cancelado, acrescente sufixo na chave, ex.: `-r2`.)*

---

## 5. Resposta Após o Disparo e Tratamento de Callbacks

Após iniciar o(s) run(s), responda de forma concisa informando:
1. O(s) **`runId`** e `key` iniciados + resumo dos parâmetros efetivos (incluindo `notifyThreadId`, `autoApprove*` e eventuais blocos sequenciais pendentes).
2. Onde aprovar eventuais exceções humanas (`approve-plan` no Nível 2, `review-limit`, `tdd-escape-hatch` ou aprovação manual quando `autoApprove* = false`): **Workflows → Needs you** no T3 Code.
3. Comandos rápidos de acompanhamento: `t3 workflow list` e `t3 workflow show <runId>`.

### Ao receber retorno automático do workflow nesta thread
- **`[WORKFLOW COMPLETED ...]`:** verifique se há próximo bloco `SEQUENTIAL` desbloqueado ou blocos `PARALLEL` ainda em andamento; se houver próximo bloco sequencial pronto, dispare-o (ou consolide e apresente o resumo final pronto para commit/PR ao usuário).
- **`[WORKFLOW ESCALATION ...]`:** siga o **Protocolo de Imprevisto (Seção 1A)** — inspecione os achados P0/P1 em modo somente leitura e proponha objetivamente ao usuário elevar `tier`/`critical` (modelos mais fortes), ajustar o Plano Técnico (entrando em `/plan` se for desvio estrutural) ou dividir a entrega.

### Checklist obrigatório Pré-Push / Pré-PR (quando o projeto usa Git e houver autorização para subir branch ou abrir PR)
1. Consulte o `CONTRIBUTING.md` e o `AGENTS.md` (quando existirem) para confirmar convenção de **nome de branch**, **branch base** (definida no projeto; senão `main`/padrão do repositório), **padrão de commits**, **estratégia de merge** e **seções obrigatórias do PR**.
2. Confira o nome da branch atual (`git branch --show-current`): se estiver fora do padrão (ex.: sem prefixo `feat/`/`fix/`/`docs/`/`refactor/`/`chore/`/`test/`/`hotfix/` ou com prefixo de ferramenta), **renomeie localmente (`git branch -m <novo-nome>`) ANTES de fazer `git push` ou abrir o PR**.
