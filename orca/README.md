# Guia Prático PERA no Orca

Estrutura unificada para operar o fluxo **PERA** (Nível 1, Nível 2 e Nível 3 Fases 1/2/3) no **Orca** sem quebrar o setup existente do T3 Code.

---

## 1. Arquitetura no Orca

- **Centro de Comando (Bot `pera`):** coordena demandas de Nível 2 e Nível 3 usando **Items**, **Needs you** (cards com botões de aprovação) e **Orca Orchestration** (`worker-start` / `send`).
- **Separação rígida de responsabilidades:**
  - **Bot `pera` (modelo forte):** dono de worktrees, branches convencionais, commit de congelamento TDD (`freeze-red`), auditoria de testes congelados (`check-frozen`), commit final, `git push`, PR e atualização de Issues/Items. Os perfis `orchestratorSimple` / `orchestratorGeneral` definem apenas o modelo do próprio Bot/coordenador (`orca bot set`) e **nunca** devem ser disparados como workers via `worker-start`.
  - **Workers somente leitura (`readonlySimple` / `readonlyGeneral` / `readonlyCritical`):** toda auditoria, investigação, diagnóstico ou coleta de contexto antes de planejar/implementar (inclusive antes do plano curto do Nível 2) deve ser delegada a `readonlySimple` (ou `readonlyGeneral` / `readonlyCritical` conforme o risco), e o próprio Bot monta o plano com base no relatório.
  - **Workers implementadores (`opencode` / `codex` / `antigravity`):** apenas editam código/testes no worktree entregue e rodam validações locais (`test`, `lint`, `typecheck`, `build`). Proibidos de mexer em branch, commit, push ou PR.
  - **Workers revisores (`readonlyGeneral` / `readonlyCritical`):** estritamente somente leitura, foco exclusivo em P0/P1 confirmado + convergência cirúrgica (máx. 3 ciclos).
- **Chats comuns de worktree:** continuam ideais para ajustes rápidos de **Nível 1** (1–2 linhas) ou **`$pera-review`** avulso.

---

## 2. Arquivos Criados (`~/.agents/pera/`)

| Arquivo | Função |
|---|---|
| `~/.agents/pera/models.json` | Fonte única dos **9 perfis canônicos** no formato do Orca (`agent`, `model`, `effort`, `alternatives`). |
| `~/.agents/pera/bin/pera-model.mjs` | Resolve flags `--agent --model [--effort]` para o Orca e troca perfis em 1 comando quando bater cota. |
| `~/.agents/pera/bin/pera-git-guard.mjs` | Guardrails determinísticos de Git: `verify-workspace`, `freeze-red` e `check-frozen`. |
| `~/.agents/pera/BOT-SOUL.md` | Constituição (`SOUL.md`) pronta do Bot `pera`. |

---

## 3. Comandos Rápidos

### Ver ou trocar perfis de modelo (quando bater cota de 5h)
> **No Windows (PowerShell):** substitua `~/.agents/pera/...` por `"$env:USERPROFILE\.agents\pera\..."`, pois o `node.exe` não expande `~` quando chamado pelo PowerShell.

```bash
# macOS / Linux — Listar todos os 9 perfis ativos
node ~/.agents/pera/bin/pera-model.mjs list

# Obter flags prontas para um perfil
node ~/.agents/pera/bin/pera-model.mjs get implementerGeneral --json

# Trocar um perfil para outra assinatura/provider em 1 comando
node ~/.agents/pera/bin/pera-model.mjs switch implementerGeneral antigravity
node ~/.agents/pera/bin/pera-model.mjs switch readonlyCritical codex
```

```powershell
# Windows (PowerShell)
node "$env:USERPROFILE\.agents\pera\bin\pera-model.mjs" list
node "$env:USERPROFILE\.agents\pera\bin\pera-model.mjs" get implementerGeneral --json
node "$env:USERPROFILE\.agents\pera\bin\pera-model.mjs" switch implementerGeneral antigravity
```

### Trocar o cérebro do Bot `pera`
```bash
orca bot set --bot pera --agent codex --model gpt-6.3-astra --effort medium
orca bot set --bot pera --agent antigravity --model gemini-4-neon --effort medium
```

### Guardrails determinísticos de Git (usados pelo Bot)
```bash
# Validar worktree e normalizar nome de branch convencional (protegendo main/staging)
node ~/.agents/pera/bin/pera-git-guard.mjs verify-workspace /caminho/worktree --branch feat/minha-feature --auto-normalize

# Congelar testes Red da Fase 3A
node ~/.agents/pera/bin/pera-git-guard.mjs freeze-red /caminho/worktree 142 tests/foo.test.ts

# Provar que nenhum teste congelado foi tocado na Fase 3B (exit 0 = OK, exit 2 = violação)
node ~/.agents/pera/bin/pera-git-guard.mjs check-frozen /caminho/worktree <frozenSha> tests/foo.test.ts
```

```powershell
# Windows (PowerShell)
node "$env:USERPROFILE\.agents\pera\bin\pera-git-guard.mjs" verify-workspace D:\caminho\worktree --branch feat/minha-feature --auto-normalize
node "$env:USERPROFILE\.agents\pera\bin\pera-git-guard.mjs" freeze-red D:\caminho\worktree 142 tests/foo.test.ts
node "$env:USERPROFILE\.agents\pera\bin\pera-git-guard.mjs" check-frozen D:\caminho\worktree <frozenSha> tests/foo.test.ts
```

---

## 4. Pegadinhas do Orca já tratadas automaticamente

1. **OpenCode exige worktree existente para `--model`:** em implementação, o Bot cria o worktree primeiro (`orca worktree create --base-branch staging`); em tarefas somente leitura (`readonly*`), o Bot aponta para o repositório principal (`--worktree path:<repoRoot>`) ou para o worktree já existente da tarefa — **nunca** cria worktree/branch extra só para leitura.
2. **DeepSeek no OpenCode (`effortsKnown: false` no probe):** o `orca agent models` retorna `effortsKnown: false` para `opencode/deepseek-v4.1-flash-free`, mas o modelo suporta `default`, `low`, `high` e `max` — por isso `implementerCritical` (e a alternativa OpenCode de `readonlyGeneral`) usam `"effort": "max"`.
3. **Convivência com T3 Code:** `~/.t3/` foi mantido 100% intacto; as skills `pera-*` em `~/.agents/skills/` operam em modo dual (detectam automaticamente Orca vs T3 Code).

---

## 5. Permissões recomendadas do OpenCode (`~/.config/opencode/opencode.json`)

> Este arquivo **não** é copiado nem sobrescrito por `scripts/install.mjs` ou `scripts/sync-from-local.mjs` porque costuma conter configuração pessoal de MCPs e tokens.

Política recomendada no formato **V2** (*allow-by-default* + exceções sensíveis; a última regra que casar vence):

- **`allow` automático (zero interrupção durante implementação):**
  - `read` e `edit` no projeto (protegendo `.env*`, liberando `.env.example`);
  - `external_directory` para `~/.agents/**`, `/tmp/**`, `/private/tmp/**` e `~/Developer/**` (no Windows, adapte para `%USERPROFILE%/.agents/**`, `%TEMP%/**` e a pasta raiz onde ficam seus repositórios, ex.: `D:/Developer/**`);
  - `shell` (`*`) liberado para comandos compostos (`&&`, `|`), `orca`, builds, testes e leitura Git;
  - MCP `github` somente leitura (`github_issue_read`, `github_get_*`, `github_list_*`, `github_search_*`, `github_pull_request_read`).
- **`ask` (pede confirmação humana antes de executar):**
  - Dependências: `*npm install*`, `*npm i *`, `*npm uninstall*`, `*pnpm add*`, `*yarn add*`;
  - Git/GitHub de escrita: `*git commit*`, `*git checkout*`, `*git switch*`, `*git push*`, `*git reset*`, `*git clean*`, `*git rebase*`, `*git merge*`, `*git branch -D*`, `*git branch -d*`, `*gh pr create*`, `*gh pr merge*`, `*gh issue create*`, `*gh issue comment*`;
  - Leitura de `.env*`, escrita no MCP `github_*` e qualquer chamada ao MCP `hostinger_*` (se configurado).
- **`deny` (bloqueado sempre):**
  - `*rm -rf*`, `*sudo *` e edição direta de `.env*`.

> **Após editar `opencode.json`:** execute **`opencode reload`** para recarregar a configuração no daemon em background (novos workers ou o próximo turno passam a usar a política atualizada).

---

## 6. Limpeza de Worktrees e Branches no Orca

- **Regras automáticas do Orca (`orca workspace cleanup`):** `bot-workspaces`, `merged`, `unchanged` (1 dia) e `orchestration-workers` ativas, preservando `keepWhen: "uncommitted"` (nunca apaga alterações não commitadas).
- **Auditoria / Fase 2 (`readonly*`):** o Bot **não cria worktree novo** — aponta direto para o repositório principal (`--worktree path:<repoRoot>`) ou para um worktree já existente da tarefa.
- **Pós-merge ou descarte:** o Bot limpa worktree + branch local mergeada (sem `--force`; se houver alterações não commitadas, para e avisa antes):
  ```bash
  orca worktree rm --worktree <selector> --delete-branch --json
  ```
- **Limpeza manual sob demanda:** rode `orca workspace cleanup preview` para inspecionar e `orca workspace cleanup run` para aplicar.
