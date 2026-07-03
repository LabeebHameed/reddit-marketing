import { generateObject } from "ai";
import { z } from "zod";
import { getConfiguredModel } from "./provider";
import { logAiUsage } from "./usage";

const classificationSchema = z.object({
  results: z.array(
    z.object({
      index: z.number().describe("index of the post in the input list"),
      relevance: z.number().min(0).max(1),
      intent: z.enum(["seeking_solution", "discussing_problem", "off_topic"]),
      reason: z.string().max(200),
    }),
  ),
});

export type ClassificationItem = {
  title: string;
  body: string;
  subreddit: string;
};

export type ClassificationResult = {
  relevance: number;
  intent: "seeking_solution" | "discussing_problem" | "off_topic";
  reason: string;
};

const BODY_TRUNCATE = 700;

/**
 * Classifies a batch of prefiltered posts against one product in a single AI call.
 * Returns results aligned to input indexes (missing indexes default to off_topic).
 */
export async function classifyOpportunities(
  product: { name: string; description: string; targetAudience?: string | null },
  items: ClassificationItem[],
): Promise<ClassificationResult[]> {
  const { model, modelId } = await getConfiguredModel();

  const list = items
    .map(
      (item, i) =>
        `[${i}] r/${item.subreddit} — "${item.title}"\n${item.body.slice(0, BODY_TRUNCATE)}`,
    )
    .join("\n\n---\n\n");

  const result = await generateObject({
    model,
    schema: classificationSchema,
    system: `You judge whether Reddit posts are genuine opportunities to helpfully mention a product.
Score relevance 0-1: does this person have the problem the product solves, right now?
Intent:
- seeking_solution: explicitly asking for tools/services/recommendations/help
- discussing_problem: has the problem but isn't asking for solutions
- off_topic: keyword coincidence, hiring post, showcase, news, or otherwise not an opportunity
Be strict — replying to marginal posts damages the account. Rants about a competitor count as
seeking_solution only when the poster sounds open to switching.`,
    prompt: `Product: ${product.name}
What it does: ${product.description}
${product.targetAudience ? `Audience: ${product.targetAudience}` : ""}

Posts to classify:

${list}`,
  });

  await logAiUsage("classify", modelId, result.usage, { batchSize: items.length });

  const byIndex = new Map(result.object.results.map((r) => [r.index, r]));
  return items.map((_, i) => {
    const r = byIndex.get(i);
    return r
      ? { relevance: r.relevance, intent: r.intent, reason: r.reason }
      : { relevance: 0, intent: "off_topic" as const, reason: "not classified by model" };
  });
}
