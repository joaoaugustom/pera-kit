# Guia Prático PERA no Orca

Estrutura unificada para operar o fluxo **PERA** (Nível 1, Nível 2 e Nível 3 Fases 1/2/3) no **Orca** sem quebrar o setup existente do T3 Code.

---

## 1. Arquitetura no Orca

- **Centro de Comando (Bot `pera`):** coordena demandas de Nível 2 e Nível 3 usando **Items**, **Needs you** (cards com botões de aprovação) e **Orca Orchestration** (`worker-start` / `send`).
- **Separação rígida de responsabilidades:**
  - **Bot `pera` (modelo forte):** dono de worktrees, branches convencionais, commit de congelamento TDD (`freeze-red`), auditoria de testes congelados (`check-frozen`), commit final, `git push`, PR e atualização de Issues/Items.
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
```bash
# Listar todos os 9 perfis ativos
node ~/.agents/pera/bin/pera-model.mjs list

# Obter flags prontas para um perfil
node ~/.agents/pera/bin/pera-model.mjs get implementerGeneral --json

# Trocar um perfil para outra assinatura/provider em 1 comando
node ~/.agents/pera/bin/pera-model.mjs switch implementerGeneral antigravity
node ~/.agents/pera/bin/pera-model.mjs switch readonlyCritical codex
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

---

## 4. Pegadinhas do Orca já tratadas automaticamente

1. **OpenCode exige worktree existente para `--model`:** o Bot sempre cria o worktree primeiro (`orca worktree create --base-branch staging`) e só depois inicia o worker OpenCode naquele worktree.
2. **DeepSeek no OpenCode (`effortsKnown: false` no probe):** o `orca agent models` retorna `effortsKnown: false` para `opencode/deepseek-v4.1-flash-free`, mas o modelo suporta `default`, `low`, `high` e `max` — por isso `implementerCritical` (e a alternativa OpenCode de `readonlyGeneral`) usam `"effort": "max"`.
3. **Convivência com T3 Code:** `~/.t3/` foi mantido 100% intacto; as skills `pera-*` em `~/.agents/skills/` operam em modo dual (detectam automaticamente Orca vs T3 Code).
