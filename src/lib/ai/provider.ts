import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import { getSetting, type AiProviderConfig } from "@/lib/settings";

export type ResolvedModel = { model: LanguageModelV4; modelId: string };

/** Test seam: set to inject a mock model. */
let modelOverride: ResolvedModel | null = null;
export function setModelOverride(override: ResolvedModel | null) {
  modelOverride = override;
}

export function resolveModel(config: AiProviderConfig): ResolvedModel {
  if (modelOverride) return modelOverride;
  const { type, model, apiKey, baseUrl } = config;
  switch (type) {
    case "openai":
      return { model: createOpenAI({ apiKey }).chat(model), modelId: model };
    case "anthropic":
      return { model: createAnthropic({ apiKey })(model), modelId: model };
    case "google":
      return { model: createGoogle({ apiKey })(model), modelId: model };
    case "custom": {
      if (!baseUrl) throw new Error("Custom AI provider requires a base URL");
      // Any OpenAI-compatible endpoint (Ollama, vLLM, OpenRouter, Groq, ...)
      const provider = createOpenAI({ apiKey: apiKey || "not-needed", baseURL: baseUrl });
      return { model: provider.chat(model), modelId: model };
    }
    default:
      throw new Error(`Unknown AI provider type: ${type}`);
  }
}

/** Resolves the operator-configured model from settings. Throws when unconfigured. */
export async function getConfiguredModel(): Promise<ResolvedModel> {
  if (modelOverride) return modelOverride;
  const config = await getSetting("ai_provider");
  if (!config?.model || (!config.apiKey && config.type !== "custom")) {
    throw new Error("AI provider is not configured — set it in Settings");
  }
  return resolveModel(config);
}
