---
name: pera-fase-1
description: Use when starting a Level 3 feature, critical business rule, database change, or migration that needs business discovery (grill-me interview, 1 question at a time), a concise 4-block Mini-PRD, size slicing assessment, and GitHub Issue creation after explicit approval. Do NOT use for trivial Level 1 tweaks or small unambiguous Level 2 tasks.
---

# PERA Fase 1 — Preparar Negócio (`grill-me` + Mini-PRD + Issue)

Conduz a etapa de alinhamento de negócio para demandas de **Nível 3** antes de qualquer planejamento técnico ou código.

## Regras estritas

1. **Não proponha arquitetura, arquivos ou código agora.** Foque exclusivamente em regras de negócio, comportamento esperado, casos de borda e limites.
2. **Entrevista objetiva (`grill-me`, 1 pergunta por vez):**
   - Use a skill `grill-me` (ou, caso não esteja disponível no provider/ambiente, faça uma entrevista objetiva, **uma pergunta clara por turno**) para destrinchar regras de negócio, casos de borda, dependências e o que **NÃO** deve ser feito até eliminar ambiguidades.
   - Evite listas longas de perguntas simultâneas.
3. **Compile o Mini-PRD (somente quando não houver mais ambiguidades):**
   - Máximo de ~40 linhas, direto e legível por humanos, sem enchimento, com exatamente **4 seções**:
     - **Problema**
     - **Solução (User Stories)**
     - **Restrições (o que NÃO fazer)**
     - **Critérios de Aceite** (em checkboxes `- [ ]`)
4. **Avaliação de tamanho e fatiamento:**
   - Se a demanda cruzar múltiplas camadas ou ficar grande demais para um único PR pequeno e revisável, proponha fatiá-la em Issues menores e independentes (com dependências explícitas entre si, ou Issue mãe com checkboxes se forem 3+) **antes** de criar no GitHub.
5. **Gate de aprovação humana antes do GitHub:**
   - Mostre o Mini-PRD (e o eventual fatiamento) para aprovação explícita do usuário.
   - **Somente após aprovação**, crie a(s) Issue(s) no GitHub com esse conteúdo no corpo (preferindo o MCP do GitHub `issue_write`, usando `gh` apenas como fallback com `--body-file`).
6. **Parada final:**
   - Ao concluir a criação da(s) Issue(s), pare, informe o(s) link(s)/número(s) e pergunte se o usuário deseja seguir para o Planejamento Técnico (Fase 2 / skill `pera-fase-2`).

*(Opcional — pesquisa externa:* a Fase 1 não exige etapa de pesquisa. Avalie o esforço de descoberta, volume e diversidade das fontes antes de delegar: consultas pontuais ou delimitadas ficam em **`readonlySimple`**; se surgir pesquisa web ampla, extensa ou exploratória (mesmo com objetivo definido), delegue para **`readonlyResearch`** via `pera-models` — exclusivo `antigravity`, somente leitura, priorizando fontes primárias, confrontando fontes, com links e separando inferências. Se uma consulta simples crescer, escale preservando resultados já obtidos; nunca faça troca silenciosa.)*
