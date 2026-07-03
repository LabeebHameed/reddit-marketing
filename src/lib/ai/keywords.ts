import { generateObject } from "ai";
import { z } from "zod";
import { getConfiguredModel } from "./provider";
import { logAiUsage } from "./usage";

const keywordSchema = z.object({
  matchPhrases: z
    .array(z.object({ phrase: z.string(), weight: z.number().min(0.1).max(3) }))
    .describe(
      "10-20 short phrases (2-5 words) people literally type when they have the problem this product solves. Problem language, not product language.",
    ),
  searchQueries: z
    .array(z.string())
    .describe("3-6 Reddit search queries that would surface people asking for this solution"),
  negativeKeywords: z
    .array(z.string())
    .describe(
      "5-12 words/phrases that signal a post is NOT a fit (hiring posts, unrelated meanings of ambiguous terms, etc.)",
    ),
});

export type GeneratedKeywords = z.infer<typeof keywordSchema>;

export async function generateKeywordsForProduct(product: {
  name: string;
  description: string;
  url?: string | null;
  targetAudience?: string | null;
}): Promise<GeneratedKeywords> {
  const { model, modelId } = await getConfiguredModel();

  const result = await generateObject({
    model,
    schema: keywordSchema,
    system: `You generate keyword sets for monitoring Reddit. The goal is to find posts where someone
describes a problem this product solves, or asks for tool/service recommendations in its category.
Match phrases must be the words a frustrated user would actually write ("how do I keep track of",
"looking for a tool", "any app that can"), combined with domain nouns. Avoid brand names and
marketing vocabulary. Keep every phrase lowercase.`,
    prompt: `Product: ${product.name}
Description: ${product.description}
${product.url ? `URL: ${product.url}` : ""}
${product.targetAudience ? `Target audience: ${product.targetAudience}` : ""}`,
  });

  await logAiUsage("keywords", modelId, result.usage, { product: product.name });
  return result.object;
}
