// Fonte única de verdade para os 10 perfis de modelos no T3 Code (Workflows + Skills).
// Edições aqui disparam hot-reload automático nos workflows.
// Para trocar o provider de um perfil, comente o ativo e descomente o desejado.

export type ModelOption = { readonly id: string; readonly value: string };
export type ModelProfile = {
  readonly instanceId: string;
  readonly model: string;
  readonly options?: ReadonlyArray<ModelOption>;
};

export type OrchestratorTier = "simple" | "general";
export type ImplementerTier = "simple" | "general" | "critical";

export const PROFILES = {
  // 1. Orquestrador simples (tarefas Nível 2, roteamento e planejamentos leves)
  orchestratorSimple: {
    instanceId: "codex",
    model: "gpt-6.3-astra",
    options: [{ id: "reasoningEffort", value: "low" }],
  },
  // orchestratorSimple: { instanceId: "antigravity", model: "gemini-helium", options: [{ id: "thought_level", value: "high" }] },
  // orchestratorSimple: { instanceId: "opencode", model: "opencode-go/deepseek-v4.1-flash", options: [{ id: "variant", value: "high" }] },
  // orchestratorSimple: { instanceId: "claudeAgent", model: "claude-sonnet-5-6", options: [{ id: "effort", value: "medium" }] },

  // 2. Orquestrador geral (Nível 3 Fase 1/2 e coordenação complexa)
  orchestratorGeneral: {
    instanceId: "codex",
    model: "gpt-6.3-astra",
    options: [{ id: "reasoningEffort", value: "medium" }],
  },
  // orchestratorGeneral: { instanceId: "antigravity", model: "gemini-4-neon", options: [{ id: "thought_level", value: "medium" }] },
  // orchestratorGeneral: { instanceId: "opencode", model: "opencode-go/kimi-k3.2-flash", options: [{ id: "variant", value: "max" }] },
  // orchestratorGeneral: { instanceId: "claudeAgent", model: "claude-opus-5-6", options: [{ id: "effort", value: "low" }] },

  // 3. Implementador simples (tarefas simples)
  implementerSimple: {
    instanceId: "opencode",
    model: "opencode-go/hy4-flash",
    options: [{ id: "variant", value: "high" }],
  },
  //implementerSimple: { instanceId: "antigravity", model: "gemini-helium", options: [{ id: "thought_level", value: "low" }] },
  // implementerSimple: { instanceId: "codex", model: "gpt-6-luna", options: [{ id: "reasoningEffort", value: "high" }] },
  // implementerSimple: { instanceId: "claudeAgent", model: "claude-haiku-5-5", options: [{ id: "effort", value: "medium" }] },

  // 4. Implementador geral (tarefas normais)
  implementerGeneral: {
    instanceId: "opencode",
    model: "opencode-go/deepseek-v4.1-flash",
    options: [{ id: "variant", value: "low" }],
  },
  //implementerGeneral: { instanceId: "antigravity", model: "gemini-helium", options: [{ id: "thought_level", value: "low" }] },
  // implementerGeneral: { instanceId: "codex", model: "gpt-6-luna", options: [{ id: "reasoningEffort", value: "xhigh" }] },
  // implementerGeneral: { instanceId: "claudeAgent", model: "claude-haiku-5-5", options: [{ id: "effort", value: "high" }] },

  // 5. Implementador crítico (tarefas difíceis e complexas)
  implementerCritical: {
    instanceId: "opencode",
    model: "opencode-go/deepseek-v4.1-flash",
    options: [{ id: "variant", value: "max" }],
  },
  //implementerCritical: { instanceId: "antigravity", model: "gemini-helium", options: [{ id: "thought_level", value: "medium" }] },
  // implementerCritical: { instanceId: "codex", model: "gpt-6-luna", options: [{ id: "reasoningEffort", value: "max" }] },
  // implementerCritical: { instanceId: "claudeAgent", model: "claude-sonnet-5-6", options: [{ id: "effort", value: "low" }] },

  // 6. Read-only simples (pesquisas/auditoria simples)
  readonlySimple: {
    instanceId: "opencode",
    model: "opencode-go/hy4-flash",
    options: [{ id: "variant", value: "high" }],
  },
  //readonlySimple: { instanceId: "antigravity", model: "gemini-helium", options: [{ id: "thought_level", value: "medium" }] },
  // readonlySimple: { instanceId: "codex", model: "gpt-6-luna", options: [{ id: "reasoningEffort", value: "max" }] },
  // readonlySimple: { instanceId: "claudeAgent", model: "claude-sonnet-5-6", options: [{ id: "effort", value: "low" }] },

  // 7. Read-only geral (pesquisas/auditoria e review normais)
  readonlyGeneral: {
    instanceId: "antigravity",
    model: "gemini-helium",
    options: [{ id: "thought_level", value: "xhigh" }],
  },
  // readonlyGeneral: { instanceId: "opencode", model: "opencode-go/deepseek-v4.1-flash", options: [{ id: "variant", value: "high" }] },
  // readonlyGeneral: { instanceId: "codex", model: "gpt-6.3-astra", options: [{ id: "reasoningEffort", value: "low" }] },
  // readonlyGeneral: { instanceId: "claudeAgent", model: "claude-sonnet-5-6", options: [{ id: "effort", value: "medium" }] },

  // 8. Read-only critical (pesquisas/auditoria e review difíceis e complexos)
  //readonlyCritical: {
    //instanceId: "codex",
    //model: "gpt-6.3-astra",
    //options: [{ id: "reasoningEffort", value: "high" }],
  //},
  readonlyCritical: { instanceId: "antigravity", model: "gemini-4-neon", options: [{ id: "thought_level", value: "high" }] },
  // readonlyCritical: { instanceId: "opencode", model: "opencode-go/deepseek-v4.1-flash", options: [{ id: "variant", value: "max" }] },
  // readonlyCritical: { instanceId: "claudeAgent", model: "claude-opus-5-6", options: [{ id: "effort", value: "low" }] },

  // 9. Read-only Computer Use (browser / investigações visuais / validação UI)
  readonlyComputerUse: {
    instanceId: "opencode",
    model: "opencode-go/muse-ember-1.1",
    options: [{ id: "variant", value: "medium" }],
  },
  // readonlyComputerUse: { instanceId: "codex", model: "gpt-6.1-terra", options: [{ id: "reasoningEffort", value: "medium" }] },
  // readonlyComputerUse: { instanceId: "antigravity", model: "gemini-helium", options: [{ id: "thought_level", value: "medium" }] },
  // readonlyComputerUse: { instanceId: "claudeAgent", model: "claude-sonnet-5-6", options: [{ id: "effort", value: "low" }] },

  // 10. Read-only Research (pesquisa web ampla, extensa ou exploratória, mesmo com objetivo definido; exclusivo antigravity)
  readonlyResearch: {
    instanceId: "antigravity",
    model: "gemini-helium",
    options: [{ id: "thought_level", value: "high" }],
  },
} as const satisfies Record<string, ModelProfile>;

export const DEFAULT_RUNTIME_MODE = "auto" as const;

export function selectImplementerRuntimeMode(
  profile: ModelProfile,
): "auto" | "auto-accept-edits" {
  // OpenCode não tem classificador nativo de Auto no T3 Code e cai em ask para edições;
  // auto-accept-edits libera edições de arquivo mantendo aprovação para shell/externos.
  return profile.instanceId === "opencode" ? "auto-accept-edits" : DEFAULT_RUNTIME_MODE;
}

export function selectOrchestrator(tier: OrchestratorTier = "general"): ModelProfile {
  return tier === "simple" ? PROFILES.orchestratorSimple : PROFILES.orchestratorGeneral;
}

export function selectImplementer(tier: ImplementerTier): ModelProfile {
  if (tier === "simple") return PROFILES.implementerSimple;
  if (tier === "critical") return PROFILES.implementerCritical;
  return PROFILES.implementerGeneral;
}

export function selectReviewer(critical: boolean): ModelProfile {
  return critical ? PROFILES.readonlyCritical : PROFILES.readonlyGeneral;
}
