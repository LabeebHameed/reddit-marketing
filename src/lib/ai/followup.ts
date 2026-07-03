import { generateObject } from "ai";
import { z } from "zod";
import { getConfiguredModel } from "./provider";
import { logAiUsage } from "./usage";

const followupSchema = z.object({
  warrants_reply: z
    .boolean()
    .describe("true only when the reply asks us something or a short answer adds real value"),
  reason: z.string().max(150),
  draft: z
    .string()
    .optional()
    .describe("the follow-up reply text when warrants_reply is true; omit otherwise"),
  confidence: z.number().min(0).max(1),
});

export type FollowupDecision = z.infer<typeof followupSchema> & { modelUsed: string };

/**
 * Cheap heuristic run before any AI call. Returns:
 *  - "ignore": clearly needs no reply (thanks, one-word reactions)
 *  - "evaluate": worth an AI look
 */
export function followupHeuristic(replyBody: string): "ignore" | "evaluate" {
  const text = replyBody.trim().toLowerCase();
  if (text.length === 0) return "ignore";
  if (text.includes("?")) return "evaluate";
  // Short gratitude/reaction replies never need a follow-up.
  if (text.length < 60) {
    const reactionOnly = /^(thanks|thank you|thx|ty|cheers|nice|cool|great|awesome|good bot|this|\+1|lol|haha|interesting|noted|will (check|try|look)( it)?( out)?!*\.?)[\s!.]*$/i;
    if (reactionOnly.test(text)) return "ignore";
  }
  const addressesUs = /\b(you|your|u\/|how (do|does|did)|what about|does it|can it|is it)\b/i;
  return addressesUs.test(text) || text.length >= 60 ? "evaluate" : "ignore";
}

export async function decideFollowup(input: {
  product: { name: string; description: string };
  ourComment: string;
  theirReply: { author: string; body: string };
  threadTitle: string;
}): Promise<FollowupDecision> {
  const { model, modelId } = await getConfiguredModel();

  const result = await generateObject({
    model,
    schema: followupSchema,
    system: `You decide whether to reply to a response someone left on your Reddit comment, and draft
the reply when warranted. You build ${input.product.name}. Reply ONLY when they asked you something
or a factual correction/short answer genuinely helps. Never reply just to say thanks, never argue,
never pitch again — you already mentioned the product once. Keep drafts under 100 words, casual,
no links unless they asked for one.`,
    prompt: `Thread: ${input.threadTitle}

Your earlier comment:
${input.ourComment.slice(0, 800)}

u/${input.theirReply.author} replied:
${input.theirReply.body.slice(0, 800)}

Product context: ${input.product.description.slice(0, 400)}`,
  });

  await logAiUsage("followup", modelId, result.usage);
  return { ...result.object, modelUsed: modelId };
}
