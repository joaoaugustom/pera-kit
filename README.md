# PERA Kit — Política, Skills e Workflows para T3 Code + Orca

Kit portátil e multiplataforma (**Windows, macOS e Linux**) com a metodologia **PERA** para desenvolver com agentes de IA no **T3 Code** e no **Orca**:

- **5 Skills compartilhadas (`~/.agents/skills/pera-*`)**: `$pera-orquestrador`, `$pera-fase-1`, `$pera-fase-2`, `$pera-models`, `$pera-review`
- **3 Workflows duráveis do T3 Code (`~/.t3/workflows/`)**: `nivel-2`, `nivel-3-fase-3-tdd`, `nivel-3-fase-3-sem-tdd` + biblioteca de perfis (`lib/models.ts`) e guardrails (`lib/prompts.ts`)
- **Estrutura completa para o Orca (`~/.agents/pera/`)**: `models.json`, `BOT-SOUL.md`, `pera-model.mjs` e `pera-git-guard.mjs`
- **Política Global de Orquestração e Code Review P0/P1** (aplicada com merge seguro em `AGENTS.md`, `GEMINI.md` e, se existir `~/.claude`, `CLAUDE.md`)

---

## 1. Pré-requisitos

- **Node.js 18+** (usado pelo instalador e pelos scripts utilitários) — [nodejs.org](https://nodejs.org)
- **Git** instalado e disponível no terminal
- **T3 Code** e/ou **Orca** instalados
- **GitHub MCP** conectado no T3 Code (necessário para o fluxo Nível 3 com Issues e Planos Técnicos)

---

## 2. Instalação Rápida

### Windows (PowerShell)

```powershell
git clone https://github.com/joaoaugustom/pera-kit.git
cd pera-kit
.\install.ps1
```

> Se o PowerShell bloquear a execução de scripts locais (`ExecutionPolicy`), rode diretamente com Node:
> ```powershell
> node scripts\install.mjs
> ```

### macOS / Linux

```bash
git clone https://github.com/joaoaugustom/pera-kit.git
cd pera-kit
./install.sh
```

### Opções do instalador

Você pode passar qualquer flag abaixo tanto para `install.ps1` / `install.sh` quanto para `node scripts/install.mjs`:

| Flag | O que faz |
|---|---|
| `--only-t3` | Instala apenas T3 Code + Skills + Política Global (pula Orca) |
| `--only-orca` | Instala apenas Orca + Skills + Política Global (pula T3 Code) |
| `--force-models` | Sobrescreve seus arquivos `models.ts` / `models.json` existentes pelos padrões do kit |
| `--no-policy` | Não altera `AGENTS.md` / `GEMINI.md` / `CLAUDE.md` |
| `--dry-run` | Simula a instalação sem alterar nenhum arquivo |

---

## 3. Como Atualizar (quando sair novidade no repo)

### Windows
```powershell
cd pera-kit
git pull
.\install.ps1
```

### macOS / Linux
```bash
cd pera-kit
git pull
./install.sh
```

**Segurança nas atualizações:**
- **Seus modelos são preservados:** `models.ts` e `models.json` **não** são sobrescritos em atualizações (a menos que você passe `--force-models`).
- **Suas regras pessoais são preservadas:** o instalador só atualiza o bloco entre `<!-- PERA-POLICY:START -->` e `<!-- PERA-POLICY:END -->` em `AGENTS.md`, `GEMINI.md` e `CLAUDE.md`.
- **Backup automático:** qualquer arquivo alterado gera backup datado em `~/.pera-backups/`.

---

## 4. Configuração Inicial (obrigatória após instalar)

### Passo A — Escolha os modelos/providers que você tem assinatura

O kit define **9 perfis canônicos** (`orchestratorSimple`, `orchestratorGeneral`, `implementerSimple`, `implementerGeneral`, `implementerCritical`, `readonlySimple`, `readonlyGeneral`, `readonlyCritical`, `readonlyComputerUse`).

- **No T3 Code:** abra `~/.t3/workflows/lib/models.ts` (no Windows: `%USERPROFILE%\.t3\workflows\lib\models.ts`).
  - Cada perfil já vem com alternativas comentadas para **OpenCode**, **Codex**, **Antigravity** e **Claude**.
  - Basta comentar o provider que você não usa e descomentar o que você tem ativo. O T3 Code aplica **hot-reload** automaticamente ao salvar.
- **No Orca (opcional):** abra `~/.agents/pera/models.json` (no Windows: `%USERPROFILE%\.agents\pera\models.json`) ou troque por CLI:
  ```bash
  # macOS / Linux
  node ~/.agents/pera/bin/pera-model.mjs list
  node ~/.agents/pera/bin/pera-model.mjs switch implementerGeneral antigravity
  ```
  ```powershell
  # Windows (PowerShell — o node.exe não expande ~)
  node "$env:USERPROFILE\.agents\pera\bin\pera-model.mjs" list
  node "$env:USERPROFILE\.agents\pera\bin\pera-model.mjs" switch implementerGeneral antigravity
  ```

### Passo B — Conecte o GitHub MCP no T3 Code

Para usar o **Nível 3** (criar Issues na Fase 1, publicar Planos Técnicos na Fase 2 e ler Issues na Fase 3), conecte o servidor MCP do GitHub nas configurações do T3 Code.

---

## 5. Como Usar no Dia a Dia

Você não precisa decorar nomes de workflows nem comandos. Use **`$pera-orquestrador`** como ponto único de entrada no chat:

| O que você quer fazer | Exemplo de prompt no chat | O que o PERA faz |
|---|---|---|
| **Ajuste trivial (Nível 1)** | `$pera-orquestrador corrige o typo no título do header` | Edita direto (se 1–2 arquivos mecânicos sem lógica) ou delega via `$pera-models` (`implementerSimple`). |
| **Tarefa pequena e clara sem Issue (Nível 2)** | `$pera-orquestrador adiciona script typecheck no package.json e valida` | Dispara o workflow `nivel-2`: plano curto → aprovação → implementação em worktree → review P0/P1. |
| **Feature nova do zero (Nível 3 — Fase 1)** | `$pera-orquestrador quero criar filtro de busca por categoria, ainda sem issue` | Aciona `$pera-fase-1`: entrevista `grill-me` (1 pergunta por vez) → Mini-PRD → cria Issue após aprovação. |
| **Planejar Issue existente (Nível 3 — Fase 2)** | `$pera-orquestrador planeja a issue #42` | Aciona `$pera-fase-2` em `/plan` (somente leitura) → propõe Plano Técnico (com TDD `SIM`/`NÃO` e blocos paralelos) → publica na Issue após aprovação. |
| **Implementar Issue planejada (Nível 3 — Fase 3)** | `$pera-orquestrador executa a issue #42` | Lê o plano da Issue e dispara `nivel-3-fase-3-tdd` (Red → Freeze → Green) ou `nivel-3-fase-3-sem-tdd` + review P0/P1. |
| **Review independente antes de commitar** | `$pera-review revisa o diff atual contra staging` | Roda revisor somente leitura focado apenas em P0/P1 confirmados (sem postar no GitHub). |

Para detalhes completos de cada workflow, worktrees, TDD e blocos paralelos:
- **T3 Code:** leia [`t3/GUIA-PERA-T3CODE.md`](./t3/GUIA-PERA-T3CODE.md)
- **Orca:** leia [`orca/README.md`](./orca/README.md)

---

## 6. Para Mantenedores: Como Publicar Atualizações (Mac → GitHub)

Quando você evoluir as skills, workflows ou scripts na sua máquina local:

```bash
cd pera-kit

# 1. Puxa apenas arquivos da allowlist (nunca puxa settings.json, tokens ou AGENTS.md bruto)
#    e roda a auditoria de privacidade automaticamente:
node scripts/sync-from-local.mjs

# (Opcional) Se trocou de modelo só por cota temporária e não quer publicar essa troca:
node scripts/sync-from-local.mjs --skip-models

# 2. Confira o que mudou antes de subir
git diff

# 3. Publique
git add -A
git commit -m "chore: atualiza politica PERA"
git push
```

Você também pode rodar a auditoria de privacidade isoladamente a qualquer momento:
```bash
node scripts/audit-privacy.mjs
```

Ela bloqueia automaticamente caso encontre caminhos pessoais (`/Users/<user>`, `/home/<user>`, `C:\Users\<user>`), nome de usuário local, arquivos `.DS_Store`/`.env`/`settings.json` ou padrões de chaves/tokens. Para bloquear também nomes de projetos privados seus sem salvá-los no repositório, crie um arquivo local `.pera-private-terms` (ignorado pelo `.gitignore`, 1 termo por linha) ou defina `PERA_AUDIT_PRIVATE_TERMS="termo1,termo2"`.
