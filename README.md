# PERA Kit

Kit multiplataforma de skills, workflows e utilitários para usar a metodologia
PERA no T3 Code e no Orca, agnóstico de stack: funciona de projetos Next.js a
Unreal Engine e automações locais Python/XLSX.

Git, worktree e GitHub MCP são opcionais conforme o tipo de projeto. Projetos
sem Git nem tracker usam automaticamente o modo local em `docs/pera/` (criação
preguiçosa em Nível 3); a branch base vem do `AGENTS.md`/`CONTRIBUTING.md` ou,
na ausência, `main`/padrão do repositório. Os utilitários próprios do kit são
`pera-model.mjs` (perfis) e `pera-git-guard.mjs` (guardrails de Git); não há
utilitários globais de servidor ou autenticação — isso é definido no `AGENTS.md`
de cada projeto.

O fluxo completo, com níveis, fases, perfis, TDD e comandos está no
[Guia unificado PERA](./GUIA-PERA.md). O instalador o disponibiliza em
`~/.agents/pera/GUIA-PERA.md` tanto na instalação completa quanto em
`--only-t3` ou `--only-orca`.

## Instalar

Tenha Git e Node.js 18 ou superior. Na raiz do clone, confira primeiro as
pendências; `--check` é somente leitura e retorna código `0` quando está
sincronizado ou `1` quando há arquivos a instalar/atualizar.

**macOS/Linux:**

```bash
./install.sh --check
./install.sh
```

**Windows (PowerShell):**

```powershell
.\install.ps1 --check
.\install.ps1
```

Se a política do PowerShell impedir o wrapper, use `node scripts/install.mjs`.
`--only-t3` e `--only-orca` instalam um ambiente específico; o guia unificado
acompanha ambos. `--force-models` substitui os arquivos de perfis existentes.

### Migrar de uma versão antiga

`--prune-legacy` é opcional e só se aplica antes da criação do primeiro
`~/.agents/pera/.install-manifest.json`. Rode `--check` e leia a lista de
órfãos primeiro: arquivos pessoais em diretórios gerenciados que ainda não
constem no manifest podem ser incluídos nessa limpeza. Quando solicitado, o
instalador guarda backup em `~/.pera-backups/<timestamp>/` antes de remover
órfãos. Faça também um backup próprio dos arquivos pessoais e use a opção
somente depois de conferir a lista.
Para limpar os itens listados, substitua a primeira instalação normal por
`node scripts/install.mjs --prune-legacy` em qualquer sistema.
Nas próximas atualizações, o instalador remove com backup os arquivos registrados que saíram do kit.

## Atualizar

Atualize o clone e rode a verificação antes do instalador.

**macOS/Linux:**

```bash
git pull --ff-only
./install.sh --check
./install.sh
```

**Windows (PowerShell):**

```powershell
git pull --ff-only
.\install.ps1 --check
.\install.ps1
```

Depois da instalação, `--check` deve sair com código `0`. Os backups de arquivos
gerenciados ficam em `~/.pera-backups/`.

## Configurar

- No T3 Code, escolha perfis em `~/.t3/workflows/lib/models.ts`; o arquivo
  aplica hot-reload.
- No Orca, consulte ou troque perfis em `~/.agents/pera/models.json` com
  `node ~/.agents/pera/bin/pera-model.mjs` (menu interativo). No PowerShell,
  use `"$env:USERPROFILE/.agents/pera/bin/pera-model.mjs"` como caminho do
  script, pois `node.exe` não expande `~`.
- Conecte o GitHub MCP no T3 Code apenas se o projeto usar GitHub Issues. No
  Orca, configure o Bot `pera` conforme o guia; sem Git/tracker, o fluxo usa
  `docs/pera/` localmente.

## Mantenedores: publicar direto na main

Com o repositório atualizado na branch `main` e a árvore de trabalho limpa,
sincronize somente os arquivos permitidos da instalação local, confira a
auditoria de privacidade e revise o diff. A publicação de manutenção é commit
e push direto em `main`, sem PR.

**macOS/Linux:**

```bash
node scripts/sync-from-local.mjs
node scripts/audit-privacy.mjs
git status --short
git diff
git add -A
git commit -m "chore: atualiza PERA Kit"
git push origin main
```

Se quiser ignorar trocas temporárias de modelos por cota, use
`node scripts/sync-from-local.mjs --skip-models` no lugar do comando de sync
acima.

**Windows (PowerShell):**

```powershell
node scripts/sync-from-local.mjs
node scripts/audit-privacy.mjs
git status --short
git diff
git add -A
git commit -m "chore: atualiza PERA Kit"
git push origin main
```

No PowerShell, a alternativa é `node scripts/sync-from-local.mjs --skip-models`
no lugar do comando de sync acima.

`sync-from-local.mjs` usa allowlist e auditoria para evitar publicar
configurações privadas. Confira `git diff` e resolva qualquer alerta antes de
fazer commit.
