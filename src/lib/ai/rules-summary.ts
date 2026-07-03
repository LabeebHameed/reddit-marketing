import { generateObject } from "ai";
import { z } from "zod";
import type { SubredditAbout, SubredditRule } from "@/lib/reddit/types";
import { getConfiguredModel } from "./provider";
import { logAiUsage } from "./usage";

const ruleSummarySchema = z.object({
  selfPromoPolicy: z
    .enum(["banned", "restricted", "allowed", "unknown"])
    .describe(
      "banned = no self-promotion at all; restricted = allowed with conditions (ratios, flair, specific threads); allowed = generally fine; unknown = rules don't say",
    ),
  disclosureRequired: z
    .boolean()
    .describe("true if affiliation must be disclosed when mentioning your own product"),
  linkPolicy: z
    .string()
    .max(200)
    .describe("short note on link rules (e.g. 'no direct links', 'links ok in comments')"),
  toneNotes: z.string().max(300).describe("community tone and expectations for commenters"),
  redFlags: z
    .array(z.string())
    .describe("specific things that get comments removed here, per the rules"),
});

export type RuleSummary = z.infer<typeof ruleSummarySchema>;

export async function summarizeSubredditRules(
  about: Pick<SubredditAbout, "display_name" | "title" | "public_description">,
  rules: SubredditRule[],
): Promise<RuleSummary> {
  const { model, modelId } = await getConfiguredModel();

  const rulesText =
    rules.length > 0
      ? rules
          .map((r, i) => `${i + 1}. ${r.short_name}\n${r.description}`.trim())
          .join("\n\n")
          .slice(0, 6000)
      : "(no explicit rules published)";

  const result = await generateObject({
    model,
    schema: ruleSummarySchema,
    system: `You summarize subreddit rules for someone who wants to leave helpful comments that
occasionally mention a product they build. Be conservative: when rules are ambiguous about
self-promotion, prefer "restricted" over "allowed"; when rules say nothing about it, use "unknown".`,
    prompt: `Subreddit: r/${about.display_name} — ${about.title}
Description: ${about.public_description}

Rules:
${rulesText}`,
  });

  await logAiUsage("rules-summary", modelId, result.usage, { subreddit: about.display_name });
  return result.object;
}
