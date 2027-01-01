# Guia unificado PERA

Este guia explica como usar o PERA no **T3 Code** e no **Orca**, em macOS,
Windows e Linux. O ponto de entrada diário é a skill `$pera-orquestrador`; ela
classifica o pedido e encaminha para as skills, workflows do T3 Code ou
orquestração do Bot `pera` no Orca.

## 1. Fluxo comum

```mermaid
flowchart TD
    U["Pedido em linguagem natural"] --> O["$pera-orquestrador"]
    O --> N{"Nível da demanda"}
    N -->|"Nível 1: ajuste pequeno e mecânico"| N1["Resolver direto ou delegar implementerSimple"]
    N -->|"Nível 2: pequena e clara, sem Issue"| N2["Plano curto -> aprovação -> implementação -> validação e revisão"]
    N -->|"Nível 3: nova feature ou mudança relevante"| F1["Fase 1: entrevista -> Mini-PRD -> aprovação -> Issue"]
    F1 --> F2["Fase 2: plano técnico somente leitura -> aprovação -> publicação"]
    F2 --> F3{"Fase 3: TDD indicado?"}
    F3 -->|"SIM"| TDD["Testes Red -> revisão -> congelamento -> implementação Green -> revisão"]
    F3 -->|"NÃO"| SDD["Implementação -> validação proporcional -> revisão"]
    N --> REV["$pera-review: revisão avulsa"]
    N1 --> DONE
    N2 --> DONE["Entrega revisada e próximos passos alinhados"]
    TDD --> DONE
    SDD --> DONE
    REV --> DONE
```

As cinco skills compartilhadas orientam as conversas interativas. No T3 Code,
workflows duráveis executam etapas com checkpoints. No Orca, o Bot `pera`
coordena Items, aprovações `Needs you`, worktrees (quando o projeto usa Git) e
workers. Em qualquer ambiente, leia o `AGENTS.md` e o `CONTRIBUTING.md` do
projeto antes de escolher branch, validações ou fluxo de entrega.

O kit é agnóstico de stack: funciona de projetos Next.js a Unreal Engine e
automações locais Python/XLSX. Git, worktree e GitHub MCP são opcionais
conforme o tipo de projeto.

### Rastreamento e branch base

- **`AGENTS.md` / `CONTRIBUTING.md` definem primeiro** onde ficam PRDs, planos e
  tarefas (GitHub Issues, Linear, Markdown local etc.) e qual é a branch base.
- **Auto-detecção leve sem etapa extra:** sem Git nem tracker configurado (ex.:
  pasta local/OneDrive), use automaticamente o **modo local** em `docs/pera/`
  com **criação preguiçosa** — arquivos são criados apenas em Nível 3 quando
  houver Mini-PRD/Plano para salvar; Nível 1/2 não criam arquivos extras. Com
  Git + tracker identificável (ex.: remoto GitHub ou Linear no contexto), use o
  tracker.
- **Pergunte ao usuário apenas quando houver ambiguidade real.**
- **Branch base (apenas quando o projeto usa Git):** consulta ao `AGENTS.md` /
  `CONTRIBUTING.md`; se ausente, `main` ou a branch padrão do repositório.

### Níveis e fases

| Nível/fase | Use quando | O que acontece |
|---|---|---|
| **Nível 1** | Ajuste inequívoco e pequeno, como typo, texto ou link | Pode ser editado diretamente quando for mecânico, em 1–2 arquivos, sem lógica de negócio, mudança de comportamento, teste ou contrato. Se passar desse limite, delegue ou reclassifique. |
| **Nível 2** | Tarefa pequena e clara, sem Issue nem descoberta de regra de negócio | Plano curto, aprovação antes de implementar, implementação isolada quando possível, validação pertinente e revisão. |
| **Nível 3 — Fase 1** | Ideia nova, feature, regra crítica, banco ou migração sem registro no tracker | Entrevista `grill-me`, uma pergunta por vez; Mini-PRD com **Problema**, **Solução (User Stories)**, **Restrições** e **Critérios de Aceite**; avaliar recortes; registrar no tracker (ou em `docs/pera/` no modo local) só após aprovação explícita. Não desenhar arquitetura ou código nesta fase. |
| **Nível 3 — Fase 2** | Registro já tem Mini-PRD e precisa de plano técnico | Atue em `/plan` e somente leitura. Examine arquivos reais e comandos de validação do projeto; proponha plano, TDD, perfil, risco, UI, branch e dependências. Publique no tracker (ou salve em `docs/pera/`) só depois de aprovação explícita. |
| **Nível 3 — Fase 3** | Registro ou sub-item tem plano técnico aprovado | Execute o plano com TDD ou sem TDD, valide e revise. Sub-itens criados na Fase 2 com Mini-PRD derivado e plano próprio seguem direto para esta fase. |

Na Fase 2, o Plano Técnico identifica `TDD: SIM/NÃO`, `recommendedProfile`,
`criticalRisk`, `hasUi`, `branchName`, `executionOwner` e uma seção
`## Execução: Paralelo vs Sequência`. Se houver sub-itens, cada um precisa de
Mini-PRD derivado autossuficiente, dependências explícitas e plano próprio.

## 2. As cinco skills

| Skill | Função |
|---|---|
| `$pera-orquestrador` | Ponto de entrada único. Classifica o pedido, lê Issue e plano quando necessário e encaminha para skill, workflow T3 ou Bot Orca. |
| `$pera-fase-1` | Entrevista de negócio e Mini-PRD da Fase 1; registra no tracker (ou `docs/pera/`) após aprovação. |
| `$pera-fase-2` | Planejamento técnico da Fase 2 em modo `/plan`, estritamente somente leitura; publica no tracker (ou `docs/pera/`) após aprovação. |
| `$pera-models` | Resolve os perfis e delega com provider, modelo e opções da configuração ativa de cada ambiente. |
| `$pera-review` | Revisão independente, somente leitura, limitada a achados P0/P1 confirmados (avulsa apenas relata; em fluxo, 1 completa + até 3 ciclos cirúrgicos por padrão). |

## 3. Os dez perfis

Os nomes são canônicos nos dois ambientes; providers, modelos e opções são
configurados separadamente.

| Perfil | Papel |
|---|---|
| `orchestratorSimple` | Orquestração simples, Nível 1/2, roteamento e planejamento leve. |
| `orchestratorGeneral` | Orquestração complexa, Fase 1/2 e coordenação de blocos. |
| `implementerSimple` | Implementação simples e mecânica. |
| `implementerGeneral` | Implementação padrão. |
| `implementerCritical` | Implementação complexa ou de risco: schema/dados, segurança, concorrência e contratos críticos. |
| `readonlySimple` | Pesquisa e auditoria simples ou delimitada, sem escrita. |
| `readonlyGeneral` | Investigação e revisão normal, sem escrita. |
| `readonlyCritical` | Investigação e revisão de alto risco, sem escrita. |
| `readonlyComputerUse` | Validação visual, de interface ou de saída definida pelo projeto, sem editar o produto. |
| `readonlyResearch` | Pesquisa web ampla, extensa ou exploratória (múltiplas fontes, descoberta ou síntese comparativa, mesmo com objetivo definido; somente leitura; exclusivo `antigravity`). |

`readonlyResearch` é exclusivo de `antigravity` (`gemini-helium`, `high`) e é
protegido de `switch-all` (inclusive com `--force`), aparecendo em `skipped`.
Avalie o esforço de descoberta, volume e diversidade das fontes antes de
delegar (sem limites numéricos rígidos): consultas pontuais ou delimitadas
(ex.: doc oficial específica, localizar poucos sites oficiais) ficam em
`readonlySimple`; pesquisas extensas ou multi-fonte (ex.: dezenas de fontes,
fóruns, reviews, artigos científicos, múltiplas fontes desconhecidas) vão
diretamente para `readonlyResearch` — priorize fontes primárias, confronte
fontes, inclua links e separe fatos de inferências. Se uma consulta simples
crescer, escale preservando resultados já obtidos. Não é etapa obrigatória e
não há troca silenciosa.

**Validação de interface/saída (`readonlyComputerUse`):** use o método definido
no `AGENTS.md` do projeto (navegador quando web, app desktop, build de engine,
inspeção de artefato gerado ou dry-run). Autenticação remota e subida de
servidor local são definidas exclusivamente no `AGENTS.md` do projeto — o kit
não inclui helpers globais de servidor/auth. Quando houver login autenticado,
peça login manual na sessão do navegador (com intervenção humana quando
aplicável) e nunca exponha credenciais em URLs, prompts ou logs. O perfil
permanece estritamente somente leitura.

Use a configuração vigente como fonte da escolha concreta, sem assumir que o
provider ativo continua igual:

- T3 Code: `~/.t3/workflows/lib/models.ts`. O arquivo define `instanceId`,
  `model` e `options`; trocar uma alternativa e salvar aplica hot-reload nos
  workflows.
- Orca: `~/.agents/pera/models.json`. Consulte e altere com
  `pera-model.mjs`, descrito no apêndice técnico.

No Orca, `orchestratorSimple` e `orchestratorGeneral` escolhem o modelo do Bot
coordenador; não os inicie como workers. Investigações usam um perfil
`readonly*`. Workers implementadores usam `implementer*` e recebem um
worktree já preparado pelo coordenador.

## 4. TDD, blocos e revisão

### Escolha de TDD

Use `TDD: SIM` para lógica crítica de negócio, parsers/transformações de dados,
concorrência, schema/persistência, segurança, cálculos ou bugs recorrentes. Na Fase 3A, o implementador cria
somente testes que demonstram a falha (**Red**); depois da revisão, os testes
são congelados. Na Fase 3B, um worker novo implementa a solução (**Green**) e
não pode alterar, remover, enfraquecer ou marcar como `skip` os testes
congelados. O guardrail confirma essa imutabilidade.

Use `TDD: NÃO` para UI/layout, rotas simples, configuração ou infraestrutura
quando não houver lógica crítica a especificar primeiro. Faça as validações
proporcionais ao plano e aos comandos reais de validação definidos pelo projeto
(`AGENTS.md`, manifestos ou scripts locais).

### Blocos

Marque como `PARALLEL` somente partes independentes, sem conflito de arquivos
nem dependência entre si. Cada bloco paralelo precisa de seu próprio worktree.
Marque como `SEQUENTIAL` o que depende de outro bloco e indique `dependsOn`.
Sem worktree, rode um único bloco por vez no mesmo diretório.

### Revisão

O bloqueio é exclusivo para P0/P1 confirmados: defeito lógico, Critério de
Aceite não atendido, violação de restrição aprovada, falha de segurança,
exposição de secrets, risco de corrupção de dados/schema, regressão grave ou
alteração de teste congelado. Para cada achado confirmado, exija arquivo, linha,
severidade, defeito, impacto, causa raiz (somente se evidenciada, sem
especulação), recomendação breve orientativa (sem código; o implementador pode
escolher outra solução válida) e como validar com resultado esperado.
Hipóteses, P2/P3, nits e questões já cobertas por lint/typecheck/CI não
bloqueiam.

O padrão é uma revisão completa por fase seguida de até **3 ciclos** de
correção pelo implementador e revisão cirúrgica apenas dos P0/P1 confirmados
pendentes da rodada anterior e regressões óbvias da correção. Pare quando
resolvidos; se persistirem, devolva ao implementador; após a terceira correção
reavaliada com pendências, peça decisão humana (`Needs you` no bot). Review
avulso apenas relata os achados, sem iniciar correções. Revisores atuam em modo
somente leitura (não editam arquivos, alteram Git nem publicam no GitHub).

## 5. Aprovações e propriedade das ações

- **Fase 1:** aprove Mini-PRD e eventual divisão antes de registrar no tracker.
- **Fase 2:** aprove o Plano Técnico antes de publicar comentário ou sub-itens.
- **Nível 2:** aprove o plano curto antes da implementação.
- **Nível 3:** resolva exceções de TDD, UI ou limite de revisão nos checkpoints
  do ambiente.
- **Entrega externa:** commit, push, PR e mutações no GitHub exigem autorização
  explícita e seguem as políticas do repositório. A aprovação automática de um
  workflow T3 para entrega limpa não autoriza publicação externa.

## 6. T3 Code

### Workflows duráveis

| Workflow | Uso |
|---|---|
| `nivel-2` | Plano curto, aprovação, implementação, UI opcional e revisão P0/P1. |
| `nivel-3-fase-3-tdd` | Fase 3A Red, revisão e congelamento; worker limpo na 3B Green; proteção dos testes; revisão. |
| `nivel-3-fase-3-sem-tdd` | Implementação da Fase 3, validação UI quando indicada e revisão. |

Os workflows usam `~/.t3/workflows/lib/models.ts` e o guardrail de
`~/.t3/workflows/lib/prompts.ts`. Em projetos com Git, `useWorktree` é `true` por
padrão; o local padrão é `~/.t3/worktrees` ou o caminho de worktrees configurado
em Settings. Os workers seguintes reutilizam o worktree do run. A verificação
protege as branches protegidas e normaliza a branch quando o plano define
`branchName`. Não execute blocos paralelos com `useWorktree: false`. Sem Git,
não há worktree/branch: o workflow atua no diretório do projeto.

Em delegações interativas fora de workflow, `$pera-models` lê o perfil de
`models.ts`: chame `orchestrator_capabilities` uma vez antes do primeiro
`delegate_task` da thread e mapeie `instanceId` para
`target.providerInstanceId`, junto com o `model` e `options` exatos. Use
`isolation: "worktree"` se duas tarefas puderem editar ao mesmo tempo.

O limite padrão é `maxReviewFixes: 3`. Após o limite, `Needs you` permite
autorizar mais um ciclo, escalar ao orquestrador, prosseguir ou abortar.
`autoFreezeRedTests` e `autoApproveDelivery` são `true` por padrão; com revisão
aprovada e sem exceções, o workflow pode avançar sem checkpoint manual nesses
dois pontos. Use `false` quando o usuário pedir aprovação manual explícita.

### Iniciar pela CLI

`--key` é obrigatório e `--input` recebe JSON inline. Use a MCP
`t3_workflow` quando estiver disponível; pela CLI, um exemplo de Nível 2 é:

**macOS/Linux (zsh ou bash):**

```bash
t3 workflow start nivel-2 \
  --key "n2-typecheck" \
  --input '{"project":"/caminho/absoluto/repositorio","task":"Adicionar typecheck e validar","tier":"general","critical":false,"hasUi":false,"useWorktree":true,"baseRef":"main","maxReviewFixes":3}' \
  --json
```

**Windows (PowerShell):**

```powershell
$payload = @{
  project        = (Resolve-Path .).Path
  task           = "Adicionar typecheck e validar"
  tier           = "general"
  critical       = $false
  hasUi          = $false
  useWorktree    = $true
  baseRef        = "main"
  maxReviewFixes = 3
} | ConvertTo-Json -Compress

t3 workflow start nivel-2 --key "n2-typecheck" --input $payload --json
```

Para a Fase 3, informe `issueUrl` (referência do tracker do projeto: GitHub Issue, Linear ou Markdown local em `docs/pera/`) e escolha o workflow conforme `TDD: SIM/NÃO`.
No workflow TDD também pode informar `autoFreezeRedTests`; em ambos pode usar
`block` para executar um bloco e `notifyThreadId` para receber callback na
thread do orquestrador. Chaves de runs novos devem ser únicas. Acompanhe com
`t3 workflow list` e `t3 workflow show <runId>`.

## 7. Orca

O Orca não executa os três arquivos de workflow TypeScript. O Bot `pera`
coordena a demanda por **Items**, checkpoints **Needs you**, worktrees (quando
o projeto usa Git) e `orca orchestration`. O coordenador é o dono de branches,
congelamento TDD, commit final, push e PR; workers implementadores editam e
validam somente arquivos no workspace atribuído. Workers read-only não escrevem
no projeto, Git ou GitHub/tracker.

Na primeira configuração do Bot, crie `pera` em **Bots**, configure seu
provider/modelo a partir do perfil de orquestração atual e peça ao Bot para
ler `~/.agents/pera/BOT-SOUL.md` como sua `SOUL.md`. Se o projeto usar GitHub,
confirme que a autenticação necessária está ativa com `gh auth status`; sem
Git/tracker, o Bot usa automaticamente o modo local em `docs/pera/` (criação
preguiçosa em Nível 3).

No Nível 2, o Bot abre um Item, prepara plano curto e espera aprovação antes de
codificar. Na Fase 3, cria worktree (se houver Git) e workers; a Fase 3A TDD
congela os testes aprovados, e a Fase 3B usa worker novo com a trava de
imutabilidade. Para `hasUi: true`, usa `readonlyComputerUse` com o método de
validação de interface/saída definido no `AGENTS.md` (ex.: navegador em projeto
web, app desktop, build de engine, inspeção de artefato ou dry-run). Blocos
paralelos usam worktrees separados; dependências sequenciais só começam quando
desbloqueadas. Sem Git, blocos rodam em sequência no diretório do projeto.

Para perfis, o Bot usa `models.json` e `pera-model.mjs`; para Git determinístico
(quando o projeto usa Git), usa `pera-git-guard.mjs`. Os comandos ficam no
apêndice abaixo. O kit não inclui utilitários de servidor ou autenticação.

## 8. Limpeza e encerramento

- **Orca:** `orca workspace cleanup preview` mostra candidatos e
  `orca workspace cleanup run` aplica a limpeza. Regras automáticas incluem
  workspaces do Bot, worktrees mergeados, inalterados há um dia e worktrees de
  workers de orquestração conforme a política ativa;
  `keepWhen: "uncommitted"` preserva alterações não commitadas. Depois de
  confirmar merge ou descarte, o Bot pode remover worktree e branch com
  `orca worktree rm --worktree <selector> --delete-branch --json`.
- **T3 Code:** os worktrees ficam em `~/.t3/worktrees` ou na pasta definida em
  Settings. Confira o estado da entrega antes de remover; preserve alterações
  não commitadas. Não remova worktree enquanto houver bloco, revisão ou run
  dependente.

## 9. Exemplos de pedidos

Use estes exemplos como ponto de partida; informe repositório, Issue, escopo e
base quando forem relevantes.

| Objetivo | Pedido |
|---|---|
| Ajuste trivial | `$pera-orquestrador corrige o typo no título da navbar` |
| Nível 2 | `$pera-orquestrador adiciona typecheck ao projeto Next.js e valida` |
| Nova feature (web) | `$pera-orquestrador quero adicionar filtros na listagem; vamos esclarecer regras antes do registro` |
| Nova feature (engine/automação) | `$pera-orquestrador quero exportar relatório XLSX no script Python; vamos esclarecer regras antes do registro` |
| Planejar Issue | `$pera-orquestrador planeja a issue #142 em /plan` |
| Executar plano | `$pera-orquestrador executa a issue #142 conforme o Plano Técnico aprovado` |
| Revisão avulsa | `$pera-review revisa o diff atual contra a branch base, rodada 1` |
| Blocos independentes | `$pera-orquestrador executa B1 e B2 em paralelo na issue #142` |
| Aprovação Orca | `Plano aprovado. Pode iniciar o worker no worktree preparado.` |
| Aprovar publicação | `Entrega aprovada; pode commitar e abrir PR contra a base indicada no CONTRIBUTING.md.` |

## Apêndice A — CLI técnico do Orca

### Perfis: consultar, trocar e ajustar

Resolva o perfil antes de montar `worker-start`; passe `--effort` somente se o
valor retornado não for `null`.

**macOS/Linux:**

```bash
node ~/.agents/pera/bin/pera-model.mjs list
node ~/.agents/pera/bin/pera-model.mjs get implementerGeneral --json
node ~/.agents/pera/bin/pera-model.mjs switch implementerGeneral antigravity
node ~/.agents/pera/bin/pera-model.mjs switch-all claude --dry-run
node ~/.agents/pera/bin/pera-model.mjs set readonlyGeneral --model gemini-4-neon --effort high
node ~/.agents/pera/bin/pera-model.mjs set implementerSimple --agent codex --model gpt-6-luna --effort low --save-alt
node ~/.agents/pera/bin/pera-model.mjs
```

**Windows (PowerShell):**

```powershell
node "$env:USERPROFILE\.agents\pera\bin\pera-model.mjs" list
node "$env:USERPROFILE\.agents\pera\bin\pera-model.mjs" get implementerGeneral --json
node "$env:USERPROFILE\.agents\pera\bin\pera-model.mjs" switch implementerGeneral antigravity
node "$env:USERPROFILE\.agents\pera\bin\pera-model.mjs" switch-all claude --dry-run
node "$env:USERPROFILE\.agents\pera\bin\pera-model.mjs" set readonlyGeneral --effort high
node "$env:USERPROFILE\.agents\pera\bin\pera-model.mjs"
```

`switch-all` aceita `--dry-run`; `set` aceita `--agent`, `--model`,
`--effort <valor|none>`, `--save-alt [nome]`, `--force` e `--json`. Use
`--force` somente ao trabalhar com agent/provider customizado. A troca vale
para os próximos workers; trocar o modelo do próprio Bot é uma configuração à
parte.

### Bot, Item e worker

Consulte `orchestratorGeneral` ou `orchestratorSimple` e configure o Bot com os
valores atuais:

```bash
orca bot set --bot pera --agent <agent> --model <model> --effort <effort>
orca bot item add --title "Implementar filtros na listagem" --done-means "Critérios de aceite atendidos e revisão concluída"
```

O perfil do worker vem de `get <perfil> --json`. Use os flags retornados,
`--environment local`, um `--worktree path:<caminho>` preparado pelo
coordenador e, no Bot, `--item <n>`. Para briefs multilinha, prefira
`--spec-file <arquivo>`:

```bash
orca orchestration worker-start --environment local --worktree path:/caminho/do/worktree --agent <agent> --model <model> --effort <effort> --spec-file ./brief.md --item <n>
```

Em conversa fora de Item, retire `--item <n>`. Um worker implementador não
cria worktree/branch nem faz commit, push ou PR. O Bot cria um worktree por
bloco `PARALLEL`; `run-create` e `task-create --deps` registram execução e
dependências, e `send` entrega instruções/continuação ao worker.

### Guardrails determinísticos de Git

Esses comandos são para o coordenador/Bot e alteram Git quando indicado:

```bash
node ~/.agents/pera/bin/pera-git-guard.mjs verify-workspace /caminho/worktree --branch docs/guia-pera --auto-normalize
node ~/.agents/pera/bin/pera-git-guard.mjs freeze-red /caminho/worktree 142 tests/busca.test.ts
node ~/.agents/pera/bin/pera-git-guard.mjs check-frozen /caminho/worktree <frozenSha> tests/busca.test.ts
```

**PowerShell:**

```powershell
node "$env:USERPROFILE\.agents\pera\bin\pera-git-guard.mjs" verify-workspace D:\repos\worktree --branch docs/guia-pera --auto-normalize
node "$env:USERPROFILE\.agents\pera\bin\pera-git-guard.mjs" freeze-red D:\repos\worktree 142 tests\busca.test.ts
node "$env:USERPROFILE\.agents\pera\bin\pera-git-guard.mjs" check-frozen D:\repos\worktree <frozenSha> tests\busca.test.ts
```

`verify-workspace` valida o worktree, protege as branches protegidas
(`PROTECTED_BRANCHES`) e pode normalizar o nome da branch. Aplica-se apenas a
projetos que usam Git. `freeze-red` congela somente os testes
informados, com commit `test: add red tests for #<N>`. `check-frozen` retorna
código `0` quando os testes seguem intocados e `2` quando encontra violação.

## Apêndice B — Arquivos de referência

| Conteúdo | Caminho |
|---|---|
| Guia unificado instalado | `~/.agents/pera/GUIA-PERA.md` |
| Cinco skills | `~/.agents/skills/pera-*/SKILL.md` |
| Perfis Orca e CLI | `~/.agents/pera/models.json`; `~/.agents/pera/bin/pera-model.mjs` |
| Guardrails Orca | `~/.agents/pera/bin/pera-git-guard.mjs` |
| Alma do Bot | `~/.agents/pera/BOT-SOUL.md` |
| Perfis e workflows T3 | `~/.t3/workflows/lib/models.ts`; `~/.t3/workflows/` |
| Guardrails T3 | `~/.t3/workflows/lib/prompts.ts` |

## Apêndice C — Permissões locais do OpenCode

O arquivo `~/.config/opencode/opencode.json` é configuração pessoal e não é
instalado pelo kit. Se optar por configurar permissões V2, mantenha leitura e
edição do projeto liberadas para o trabalho normal e proteja os dados pessoais:

- Permita leitura/edição do repositório e leitura do GitHub MCP.
- Peça confirmação para instalar dependências, ler arquivos `.env`, escrever
  no Git/GitHub ou chamar serviços externos.
- Bloqueie edição de `.env`, `rm -rf` e `sudo`.

No Windows, o arquivo fica em
`$env:USERPROFILE/.config/opencode/opencode.json`. Depois de editar, execute
`opencode reload` para recarregar o daemon.
