---
name: pera-fase-2
description: Use when a Level 3 tracker item already exists (GitHub Issue, Linear or local Markdown in docs/pera/, with Mini-PRD) and needs a read-only Technical Plan (Phase 2) discussed in chat before publishing to the tracker. Do NOT use for Level 1/2 tasks or for editing repository code.
---

# PERA Fase 2 — Plano Técnico e Verificação Proporcional (Somente Leitura)

Conduz a etapa de planejamento técnico de um item de **Nível 3** no tracker do projeto (GitHub Issue, Linear ou Markdown local em `docs/pera/`) diretamente no chat em modo **estritamente somente leitura**, antes da Fase 3 de implementação.

## Rastreamento agnóstico e branch base

1. **`AGENTS.md` / `CONTRIBUTING.md` definem primeiro** onde ficam PRDs, planos e tarefas e qual é a branch base.
2. **Auto-detecção leve sem etapa extra:** se não houver Git nem tracker configurado, use automaticamente o **modo local** em `docs/pera/` com **criação preguiçosa** (crie o Plano Técnico em `docs/pera/` somente após aprovação explícita). Com Git + tracker identificável (ex.: remoto GitHub ou Linear no contexto), use o tracker.
3. **Pergunte ao usuário apenas quando houver ambiguidade real.**
4. **Branch base:** só se aplica quando o projeto usa Git; consulte `AGENTS.md`/`CONTRIBUTING.md` ou use `main`/padrão do repositório. Nunca assuma outra base fixa.
5. **Adapters:** GitHub usa **GitHub MCP** (`issue_read`, `issue_write`, `sub_issue_write`, `add_issue_comment`; `gh` CLI apenas como fallback); Linear usa a integração/MCP disponível; o modo local usa arquivos Markdown em `docs/pera/` como adapter equivalente.

## Regras estritas (Somente Leitura)

- **PROIBIDO editar, criar ou remover qualquer arquivo de código no projeto.**
- **PROIBIDO modificar o estado do Git** quando o projeto usar Git (`git add`, `commit`, `checkout`, `reset`, `push` são proibidos).
- **PROIBIDO criar sub-itens ou publicar comentários no tracker antes da aprovação explícita do usuário no chat.**

## Passo a passo obrigatório

1. **Atuar em modo de planejamento (`/plan` / Planning Mode):**
   - Execute esta etapa obrigatoriamente em **modo de planejamento (`/plan`)** antes de gerar o Plano Técnico.
   - Se o chat ainda não estiver em `/plan`, oriente o usuário a entrar em `/plan` (ou ative o modo de planejamento quando o ambiente/provider suportar) para trabalhar exclusivamente em planejamento somente leitura.
   - Perfil recomendado para conduzir esta etapa: **`orchestratorGeneral`** (ou **`orchestratorSimple`** se a Issue for pequena/simples).

2. **Ler o registro no tracker e as políticas do projeto:**
   - Leia o Mini-PRD (corpo do item) e comentários existentes no tracker (GitHub MCP `issue_read`; Linear pela integração disponível; ou arquivo em `docs/pera/`), usando `gh` apenas como fallback no GitHub.
   - Leia o `AGENTS.md` (e o `CONTRIBUTING.md`, quando existir) da raiz do projeto para respeitar guardrails, arquitetura, políticas de branch/commits/PR (quando houver Git) e comandos reais de validação.

3. **Exploração enxuta (Somente Leitura):**
   - Explore apenas os arquivos reais relevantes para confirmar estrutura, contratos e comandos reais de validação definidos no projeto (`AGENTS.md`, manifestos ou scripts locais) — nunca invente caminhos, símbolos ou comandos.
   - Para buscas amplas ou inspeções pesadas, você pode delegar um subagente **`readonlySimple`** seguindo `pera-models` (ou usar um subagente read-only nativo no Orca quando a busca ficar no mesmo workspace/provider), reforçando as regras de somente leitura.
   - Consultas pontuais ou delimitadas ficam em **`readonlySimple`**. Se surgir necessidade real de pesquisa web ampla, extensa ou exploratória (mesmo com objetivo definido; não é etapa obrigatória), delegue para **`readonlyResearch`** (exclusivo `antigravity`, somente leitura; priorize fontes primárias, confronte fontes, inclua links e separe inferências; ao escalar de uma consulta simples, preserve resultados já obtidos; sem troca silenciosa).

4. **Apresentar o Plano Técnico enxuto direto no chat:**
   Apresente o plano diretamente na conversa para leitura e eventuais ajustes com o usuário, contendo obrigatoriamente:
   - **Arquivos e solução:** lista de arquivos a criar/alterar, fluxo enxuto da solução e eventuais impactos em banco de dados, variáveis de ambiente ou novas dependências (**que exigem aprovação explícita**).
   - **Avaliação de escopo:** se divisível em entregas independentes, proponha quebrar em **sub-itens autossuficientes** seguindo o contrato abaixo; se grande e indivisível, organize em **Blocos numerados** (`B1`, `B2`, ...).
   - **Metadados estruturados legíveis pelo `pera-orquestrador`:**
     - `TDD: SIM` ou `TDD: NÃO` + justificativa objetiva (use `SIM` para lógica crítica de negócio, parsers/transformações de dados, concorrência, schema/persistência, segurança, cálculos ou bugs recorrentes, listando os testes **Red → Green** esperados; use `NÃO` para UI/layout, rotas simples, configs ou infra);
     - `recommendedProfile`: `implementerSimple` | `implementerGeneral` | `implementerCritical` + motivo;
     - `criticalRisk`: `true` | `false`;
     - `hasUi`: `true` | `false`;
     - `branchName`: nome de branch convencional seguindo o `CONTRIBUTING.md` do repositório (ex.: `fix/...`, `feat/...`, `docs/...`, `refactor/...`, `chore/...`, `test/...`, `hotfix/...`, curto e em inglês, sem prefixo de ferramenta);
     - `executionOwner`: `workflow Fase 3 / implementer* via $pera-orquestrador (nunca execução direta no chat pelo orquestrador)`.
   - **Seção obrigatória `## Execução: Paralelo vs Sequência`:**
     - Detalhe explicitamente quais blocos, sub-issues ou fases podem rodar em **`PARALLEL`** (em worktrees separados, sem conflito de arquivos ou dependência) e quais devem rodar em **`SEQUENTIAL`** com suas respectivas dependências (`dependsOn`).

   ### Contrato de Sub-itens Autossuficientes (quando o item for quebrado na Fase 2)
   - **No chat (antes de tocar no tracker):** apresente a lista de sub-itens propostos já trazendo, para cada um, o **Mini-PRD derivado** (adaptando o Mini-PRD do item pai ao recorte daquele sub-item + decisões do Plano Técnico) e o **Plano Técnico do sub-item** (com todos os metadados obrigatórios completos), além do mapa **`PARALLEL` vs `SEQUENTIAL`** entre eles.
   - **No tracker (somente após aprovação explícita do usuário):**
     1. Crie cada sub-item colocando no **corpo** o **Mini-PRD derivado autossuficiente**, contendo:
        - Cabeçalho de rastreabilidade: `Sub-issue de #<ITEM_MAE>` (GitHub) / `Sub-item de <ITEM_MAE>` (Linear ou local) e `Depende de: #<X>` (ou `Nenhuma`);
        - Os **4 blocos padrão** adaptados ao recorte: **Problema**, **Solução (User Stories)**, **Restrições (o que NÃO fazer — herdando restrições relevantes do pai e delimitando o que pertence a outros sub-itens)** e **Critérios de Aceite** (`- [ ]` verificáveis só para esta fatia).
        - **GitHub:** `issue_write` (fallback `gh` com `--body-file`), depois vincule cada sub-issue à mãe via **`sub_issue_write`**.
        - **Linear:** crie e relacione os sub-itens pela integração/MCP disponível.
        - **Local (`docs/pera/`):** crie um arquivo Markdown por sub-item em `docs/pera/` e atualize o índice do item pai.
     2. Publique o **Plano Técnico do sub-item** (arquivos/solução + `TDD: SIM/NÃO`, `recommendedProfile`, `criticalRisk`, `hasUi`, `executionOwner` e `## Execução: Paralelo vs Sequência`) como comentário único no respectivo sub-item (ou seção no Markdown local).
     3. Publique no **item pai** um comentário consolidado com o índice dos sub-itens criados e a ordem de execução (`PARALLEL` vs `SEQUENTIAL` / `dependsOn`).

5. **Iterar e publicar somente após aprovação:**
   - Ajuste o plano (e, se aplicável, a proposta de sub-itens) no chat quantas vezes forem necessárias até receber **aprovação explícita** do usuário.
   - **Somente após aprovação explícita:**
     - **GitHub:** publique o Plano Técnico como **comentário único** na Issue via **GitHub MCP** (`add_issue_comment`; fallback com `gh issue comment --body-file` usando arquivo temporário UTF-8, ex.: `/tmp/gh-body.md` no macOS ou `$env:TEMP\gh-body.md` no Windows).
     - **Linear:** publique o Plano Técnico como comentário no item pela integração/MCP disponível.
     - **Local (`docs/pera/`):** salve o Plano Técnico no arquivo Markdown do item em `docs/pera/`.
     - **Caso quebra aprovada em sub-itens:** crie e vincule os sub-itens e publique o Plano Técnico em cada um e o índice consolidado no item pai seguindo exatamente o **Contrato de Sub-itens Autossuficientes** acima.

6. **Parada final:**
   - Informe o(s) link(s)/caminho(s) do Plano Técnico publicado (ou dos sub-itens criados/vinculados e do consolidado no item pai), pare e pergunte ao usuário se deseja iniciar a **Fase 3** (via **`$pera-orquestrador`**).
