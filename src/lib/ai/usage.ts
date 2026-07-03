import { audit } from "@/lib/audit";

type UsageLike = {
  inputTokens?: number;
  outputTokens?: number;
  promptTokens?: number;
  completionTokens?: number;
};

/** Normalizes AI SDK usage across versions and logs it for cost visibility. */
export async function logAiUsage(
  feature: string,
  modelId: string,
  usage: UsageLike | undefined,
  detail: Record<string, unknown> = {},
): Promise<{ promptTokens: number; completionTokens: number }> {
  const promptTokens = usage?.inputTokens ?? usage?.promptTokens ?? 0;
  const completionTokens = usage?.outputTokens ?? usage?.completionTokens ?? 0;
  await audit("ai.call", {
    detail: { feature, modelId, promptTokens, completionTokens, ...detail },
  });
  return { promptTokens, completionTokens };
}
