## Orchestration & Model Profiles (T3 Code + Orca)

- **No T3 Code:** perfis e opções (`reasoningEffort` / `thought_level` / `variant` / `effort`) são gerenciados em `~/.t3/workflows/lib/models.ts` com delegação via `delegate_task` e workflows duráveis em `~/.t3/workflows/`.
- **No Orca:** os 10 perfis canônicos (`orchestratorSimple`, `orchestratorGeneral`, `implementerSimple`, `implementerGeneral`, `implementerCritical`, `readonlySimple`, `readonlyGeneral`, `readonlyCritical`, `readonlyComputerUse`, `readonlyResearch`) ficam em `~/.agents/pera/models.json`, resolvidos por `node ~/.agents/pera/bin/pera-model.mjs get <perfil> --json` (no Windows PowerShell, sempre expanda o home: `node "$env:USERPROFILE\.agents\pera\bin\pera-model.mjs" get <perfil> --json`, pois o `node.exe` não expande `~`). Delegação multi-provider usa `orca orchestration worker-start` (e `orca bot item` / `Needs you` quando rodando no Bot `pera`), e guardrails determinísticos de Git usam `node ~/.agents/pera/bin/pera-git-guard.mjs` (Windows PowerShell: `node "$env:USERPROFILE\.agents\pera\bin\pera-git-guard.mjs"`). O coordenador/Bot é o único dono de worktree, branch, commit, push e PR; workers implementadores apenas editam código/testes e validam localmente.
- Em ambos os ambientes, use as skills compartilhadas em `~/.agents/skills/` (`pera-orquestrador`, `pera-models`, `pera-fase-1`, `pera-fase-2`, `pera-review`).
- O orquestrador pode editar diretamente ajustes triviais/mecânicos em qualquer nível (1–2 arquivos, sem lógica/testes, ex.: atualizar status em README/doc); qualquer implementação real de código (Nível 2/Fase 3) ou imprevisto de lógica/contrato deve ser delegada ao fluxo/implementador via `$pera-models`.
- Políticas, contratos e regras específicas de cada projeto continuam no `AGENTS.md` do respectivo repositório, que prevalece em caso de conflito.

## Code Review Rules

- **Foco exclusivo em P0/P1:** bloqueie ou solicite ajustes apenas para bugs lógicos confirmados, Critérios de Aceite da Issue não atendidos, violação de Restrições aprovadas, falhas de segurança, exposição de secrets, risco de corrupção de dados/schema, regressões graves ou adulteração de testes congelados.
- **Ignore P2/P3 e *nits*:** não reporte estilo, formatação, preferências subjetivas, sugestões de refatoração fora do escopo ou checagens mecânicas já cobertas por lint, typecheck e CI.
- **Evidência antes de bloqueio:** todo achado deve citar arquivo, linha e impacto concreto, separando defeito confirmado de hipótese. Hipóteses sem prova não bloqueiam o merge.
- **Teto de convergência (1 + 1):** revisões de acompanhamento verificam apenas se os P0/P1 anteriores foram corrigidos, sem reabrir o diff inteiro em busca de novos apontamentos.
- **Aceitável neste repositório:** entregas não precisam de perfeição estética nem de testes unitários para UI/layout/configuração quando a estratégia da Issue definir validação por build, navegador ou dry-run.
