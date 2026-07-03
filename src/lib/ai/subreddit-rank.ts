import { generateObject } from "ai";
import { z } from "zod";
import { getConfiguredModel } from "./provider";
import { logAiUsage } from "./usage";

const rankSchema = z.object({
  results: z.array(
    z.object({
      name: z.string().describe("subreddit name exactly as given, without r/"),
      relevance: z
        .number()
        .min(0)
        .max(1)
        .describe("how likely members of this subreddit are to need the product"),
    }),
  ),
});

export type SubredditCandidate = {
  name: string;
  title: string;
  description: string;
  subscribers: number;
};

/** One AI call ranking candidate subreddits for a product. */
export async function rankSubreddits(
  product: { name: string; description: string; targetAudience?: string | null },
  candidates: SubredditCandidate[],
): Promise<Map<string, number>> {
  if (candidates.length === 0) return new Map();
  const { model, modelId } = await getConfiguredModel();

  const list = candidates
    .map(
      (c) =>
        `- ${c.name} (${c.subscribers} members): ${c.title} — ${c.description.slice(0, 200)}`,
    )
    .join("\n");

  const result = await generateObject({
    model,
    schema: rankSchema,
    system: `You rate how promising subreddits are for finding people who need a specific product.
High relevance: members regularly ask for tools/help in this product's category.
Low relevance: tangential topics, meme subs, or communities hostile to any product mention.`,
    prompt: `Product: ${product.name}
What it does: ${product.description}
${product.targetAudience ? `Audience: ${product.targetAudience}` : ""}

Candidate subreddits:
${list}`,
  });

  await logAiUsage("subreddit-rank", modelId, result.usage, { candidates: candidates.length });
  return new Map(result.object.results.map((r) => [r.name.toLowerCase().replace(/^r\//, ""), r.relevance]));
}
