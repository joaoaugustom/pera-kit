---
name: pera-fase-2
description: Use when a Level 3 GitHub Issue already exists (with Mini-PRD) and needs a read-only Technical Plan (Phase 2) discussed in chat before publishing as a comment on the Issue. Do NOT use for Level 1/2 tasks or for editing repository code.
---

# PERA Fase 2 — Plano Técnico e Verificação Proporcional (Somente Leitura)

Conduz a etapa de planejamento técnico de uma GitHub Issue de **Nível 3** diretamente no chat em modo **estritamente somente leitura**, antes da Fase 3 de implementação.

## Regras estritas (Somente Leitura)

- **PROIBIDO editar, criar ou remover qualquer arquivo de código no repositório.**
- **PROIBIDO modificar o estado do Git** (`git add`, `commit`, `checkout`, `reset`, `push` são proibidos).
- **PROIBIDO criar sub-issues ou publicar comentários no GitHub antes da aprovação explícita do usuário no chat.**

## Passo a passo obrigatório

1. **Atuar em modo de planejamento (`/plan` / Planning Mode):**
   - Execute esta etapa obrigatoriamente em **modo de planejamento (`/plan`)** antes de gerar o Plano Técnico.
   - Se o chat ainda não estiver em `/plan`, oriente o usuário a entrar em `/plan` (ou ative o modo de planejamento quando o ambiente/provider suportar) para trabalhar exclusivamente em planejamento somente leitura.
   - Perfil recomendado para conduzir esta etapa: **`orchestratorGeneral`** (ou **`orchestratorSimple`** se a Issue for pequena/simples).

2. **Ler Issue e políticas do repositório:**
   - Leia o Mini-PRD (corpo da Issue) e comentários existentes via **GitHub MCP** (`issue_read`; use `gh` CLI apenas como fallback se o MCP não estiver disponível).
   - Leia o `AGENTS.md` (e o `CONTRIBUTING.md`, quando existir) da raiz do repositório para respeitar guardrails, arquitetura e políticas de branch, commits, PR e validação.

3. **Exploração enxuta (Somente Leitura):**
   - Explore apenas os arquivos reais relevantes para confirmar estrutura, contratos e os scripts reais do `package.json` (nunca invente caminhos, símbolos ou comandos).
   - Para buscas amplas ou inspeções pesadas, você pode delegar um subagente **`readonlySimple`** seguindo `pera-models` (ou usar um subagente read-only nativo no Orca quando a busca ficar no mesmo workspace/provider), reforçando as regras de somente leitura.
   - Consultas pontuais ou delimitadas ficam em **`readonlySimple`**. Se surgir necessidade real de pesquisa web ampla, extensa ou exploratória (mesmo com objetivo definido; não é etapa obrigatória), delegue para **`readonlyResearch`** (exclusivo `antigravity`, somente leitura; priorize fontes primárias, confronte fontes, inclua links e separe inferências; ao escalar de uma consulta simples, preserve resultados já obtidos; sem troca silenciosa).

4. **Apresentar o Plano Técnico enxuto direto no chat:**
   Apresente o plano diretamente na conversa para leitura e eventuais ajustes com o usuário, contendo obrigatoriamente:
   - **Arquivos e solução:** lista de arquivos a criar/alterar, fluxo enxuto da solução e eventuais impactos em banco de dados, variáveis de ambiente ou novas dependências (**que exigem aprovação explícita**).
   - **Avaliação de escopo:** se divisível em entregas independentes, proponha quebrar em **sub-issues autossuficientes** seguindo o contrato abaixo; se grande e indivisível, organize em **Blocos numerados** (`B1`, `B2`, ...).
   - **Metadados estruturados legíveis pelo `pera-orquestrador`:**
     - `TDD: SIM` ou `TDD: NÃO` + justificativa objetiva (use `SIM` apenas para lógica de negócio crítica, datas/UTC, parsers, deduplicação, cálculos ou bugs recorrentes, listando os testes **Red → Green** esperados; use `NÃO` para UI/layout, rotas simples, configs ou infra);
     - `recommendedProfile`: `implementerSimple` | `implementerGeneral` | `implementerCritical` + motivo;
     - `criticalRisk`: `true` | `false`;
     - `hasUi`: `true` | `false`;
     - `branchName`: nome de branch convencional seguindo o `CONTRIBUTING.md` do repositório (ex.: `fix/...`, `feat/...`, `docs/...`, `refactor/...`, `chore/...`, `test/...`, `hotfix/...`, curto e em inglês, sem prefixo de ferramenta);
     - `executionOwner`: `workflow Fase 3 / implementer* via $pera-orquestrador (nunca execução direta no chat pelo orquestrador)`.
   - **Seção obrigatória `## Execução: Paralelo vs Sequência`:**
     - Detalhe explicitamente quais blocos, sub-issues ou fases podem rodar em **`PARALLEL`** (em worktrees separados, sem conflito de arquivos ou dependência) e quais devem rodar em **`SEQUENTIAL`** com suas respectivas dependências (`dependsOn`).

   ### Contrato de Sub-issues Autossuficientes (quando a Issue for quebrada na Fase 2)
   - **No chat (antes de tocar no GitHub):** apresente a lista de sub-issues propostas já trazendo, para cada sub-issue, o **Mini-PRD derivado** (adaptando o Mini-PRD da Issue mãe ao recorte daquela sub-issue + decisões do Plano Técnico) e o **Plano Técnico da sub-issue** (com todos os metadados obrigatórios completos), além do mapa **`PARALLEL` vs `SEQUENTIAL`** entre sub-issues.
   - **No GitHub (somente após aprovação explícita do usuário, via GitHub MCP):**
     1. Crie cada sub-issue (`issue_write`; fallback `gh` com `--body-file`) colocando no **corpo** o **Mini-PRD derivado autossuficiente**, contendo:
        - Cabeçalho de rastreabilidade: `Sub-issue de #<ISSUE_MAE>` e `Depende de: #<X>` (ou `Nenhuma`);
        - Os **4 blocos padrão** adaptados ao recorte da sub-issue: **Problema**, **Solução (User Stories)**, **Restrições (o que NÃO fazer — herdando restrições relevantes da mãe e delimitando o que pertence a outras sub-issues)** e **Critérios de Aceite** (`- [ ]` verificáveis só para esta fatia).
     2. Vincule cada sub-issue à Issue mãe via **`sub_issue_write`**.
     3. Publique o **Plano Técnico da sub-issue** (arquivos/solução + `TDD: SIM/NÃO`, `recommendedProfile`, `criticalRisk`, `hasUi`, `executionOwner` e `## Execução: Paralelo vs Sequência`) como **comentário único** na respectiva sub-issue (`add_issue_comment`).
     4. Publique na **Issue mãe** um comentário consolidado com o índice das sub-issues criadas e a ordem de execução (`PARALLEL` vs `SEQUENTIAL` / `dependsOn`).

5. **Iterar e publicar somente após aprovação:**
   - Ajuste o plano (e, se aplicável, a proposta de sub-issues) no chat quantas vezes forem necessárias até receber **aprovação explícita** do usuário.
   - **Somente após aprovação explícita:**
     - **Caso Issue única:** publique o Plano Técnico como **comentário único** na Issue via **GitHub MCP** (`add_issue_comment`; fallback com `gh issue comment --body-file` usando arquivo temporário UTF-8, ex.: `/tmp/gh-body.md` no macOS ou `$env:TEMP\gh-body.md` no Windows).
     - **Caso quebra aprovada em sub-issues:** crie e vincule as sub-issues, publique o Plano Técnico em cada sub-issue e publique o índice consolidado na Issue mãe seguindo exatamente o **Contrato de Sub-issues Autossuficientes** acima.

6. **Parada final:**
   - Informe o(s) link(s) do comentário publicado na Issue (ou das sub-issues criadas/vinculadas e do comentário consolidado na mãe), pare e pergunte ao usuário se deseja iniciar a **Fase 3** (via **`$pera-orquestrador`**).
