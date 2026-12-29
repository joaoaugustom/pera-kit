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
- `readonlyResearch`: pesquisa web ampla, extensa ou exploratória com alto esforço de descoberta, volume ou diversidade de fontes — mesmo com objetivo definido (somente leitura; exclusivo `antigravity` / `gemini-helium` `high`; protegido de `switch-all`, inclusive `--force`). Priorizar fontes primárias, confrontar fontes, incluir links e separar inferências. Avalie a amplitude antes de delegar (sem limites numéricos rígidos): consultas pontuais ou delimitadas (ex.: doc oficial específica, localizar um ou poucos sites, até os sites oficiais de seis circuitos) ficam em `readonlySimple`; demandas extensas ou multi-fonte (ex.: descobrir dezenas de sites oficiais, investigar fóruns, comparar diversos sites de reviews, levantar artigos científicos, múltiplas fontes desconhecidas) vão diretamente para `readonlyResearch`. Se uma consulta simples crescer, escale para `readonlyResearch` preservando os resultados já obtidos. Preserva distinção entre auditoria de código e pesquisa externa, sem etapa obrigatória ou troca silenciosa.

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
   - **Nunca dispare `orchestratorSimple` / `orchestratorGeneral` como worker no Orca:** esses perfis definem apenas o modelo do próprio Bot/coordenador (`orca bot set`). Para pesquisa web ampla, extensa ou exploratória (mesmo com objetivo definido), use **`readonlyResearch`**. Para as demais auditorias, investigações, diagnósticos ou coletas de contexto antes de planejar/codar, delegue para **`readonlySimple`**, **`readonlyGeneral`** ou **`readonlyCritical`** conforme o risco.
   - Para **pesquisas/leituras rápidas no mesmo workspace e mesmo provider**, prefira subagentes read-only nativos (sem abrir Orca worker desnecessário).
   - Para `readonly*` via `worker-start`, inclua instruções explícitas de somente leitura (proibido editar arquivos, alterar Git ou postar no GitHub).
   - Para `readonlyComputerUse`, instrua o worker a usar `orca browser` em modo somente leitura, seguindo a convenção de acesso autenticado e de servidor local abaixo quando aplicável.

### Matriz de Decisão: `readonlySimple` vs `readonlyResearch`

| Demanda | Perfil |
|---|---|
| Consulta pontual | `readonlySimple` |
| Documentação oficial específica | `readonlySimple` |
| Localizar um ou poucos sites oficiais | `readonlySimple` |
| Localizar os sites oficiais de seis circuitos | `readonlySimple` |
| Descobrir dezenas de sites oficiais | `readonlyResearch` |
| Investigar experiências em diversos fóruns | `readonlyResearch` |
| Comparar diversos sites de reviews | `readonlyResearch` |
| Levantar artigos científicos sobre uma tecnologia | `readonlyResearch` |
| Pesquisa exploratória com múltiplas fontes desconhecidas | `readonlyResearch` |

### Acesso Autenticado em Ambientes Remotos de Teste (`readonlyComputerUse`)

Contrato genérico no `.env` do repositório principal (nunca copiado para worktrees isolados e nunca executado como shell):

```dotenv
TEST_SITE_URL=
TEST_SITE_USERNAME=
TEST_SITE_PASSWORD=
```

Fluxo padrão (com utilitário exclusivo `node ~/.agents/pera/bin/pera-auth-fetch.mjs --cwd <worktreePath> --json`):
1. Identificar o repositório principal correspondente ao worktree atual (ex.: `git rev-parse --git-common-dir` / `git worktree list`).
2. Consultar a documentação específica do projeto (`AGENTS.md`, `CONTRIBUTING.md`, README).
3. Verificar a existência apenas das variáveis necessárias no `.env` principal (parser literal, sem `source`/execução shell).
4. Identificar se o ambiente solicitado requer autenticação.
5. Executar acesso HTTPS autenticado em contexto descartável em memória (restrito exclusivamente à origem HTTPS exata; redirects cross-origin nunca recebem header `Authorization`).
6. Executar a validação visual. **Limite visual do Orca:** quando o `orca browser` embutido não oferecer injeção segura de HTTP Basic Auth sem expor credenciais em URL/prompt/log, use `pera-auth-fetch.mjs` para smoke/verificação HTTP segura e **solicite intervenção humana (`Needs you`)** para login manual no navegador visual (nunca coloque `user:pass@` em URLs).
7. Limpar o contexto autenticado ao final.

Regras de segurança: nunca copiar `.env` para outros worktrees; nunca expor credenciais em argumentos visíveis, URLs (`user:pass@`), logs, prompts ou relatórios; nunca disponibilizar automaticamente as credenciais aos demais perfis; validar a segurança do mecanismo do Orca antes de adotá-lo (ou solicitar intervenção quando não houver proteção suficiente).

| Cenário | Comportamento |
|---|---|
| Projeto sem `.env` e sem autenticação | Prosseguir normalmente |
| Projeto público | Acessar normalmente |
| Projeto com HTTP Basic Auth | Utilizar credenciais configuradas |
| Credenciais ausentes em ambiente protegido | Reportar bloqueio |
| Credenciais inválidas | Reportar falha sem revelar valores |
| Outra modalidade de autenticação | Respeitar o contrato específico do projeto |

### Gerenciamento de Servidor Local (`pera-server.mjs`)

Para validações visuais locais (`hasUi: true` sem ambiente remoto), use `node ~/.agents/pera/bin/pera-server.mjs <start|status|restart|stop> --cwd <worktreePath> --json` (Windows PowerShell: `$env:USERPROFILE\.agents\pera\bin\pera-server.mjs`).

| Operação | Orquestrador | Implementador | `readonlyComputerUse` |
|---|:---:|:---:|:---:|
| Identificar necessidade de servidor | ✅ | | |
| Inicialização após implementação | | ✅ | |
| Verificação de disponibilidade (`status`) | ✅ | ✅ | ✅ |
| Validação visual | | | ✅ |
| Recuperação automática limitada (1 `restart`) | | | ✅ |
| Inicialização em auditoria avulsa (`start`) | | | ✅ |
| Correção de código | | ✅ | |
| Coordenação do encerramento (`stop`) | ✅ | | |

- Em **ambiente remoto**, pule `server start` e siga o fluxo autenticado acima.
- O `readonlyComputerUse` tem exceção operacional limitada ao uso de `pera-server.mjs`. Permanecem proibidas alterações de código, dependências, configurações e Git.
- Nunca encerrar processos de terceiros, nunca compartilhar servidores entre worktrees e nunca assumir que uma porta ocupada pertence ao projeto atual.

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
