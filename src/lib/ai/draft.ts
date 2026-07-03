import { generateObject } from "ai";
import { z } from "zod";
import type { RuleSummary } from "./rules-summary";
import { getConfiguredModel } from "./provider";
import { logAiUsage } from "./usage";

const draftSchema = z.object({
  should_skip: z
    .boolean()
    .describe("true when a genuinely helpful reply that fits the rules isn't possible here"),
  skip_reason: z.string().optional(),
  content: z.string().describe("the reply text, plain Reddit markdown"),
  includes_link: z.boolean().describe("true if the reply contains any URL"),
  discloses_affiliation: z.boolean().describe("true if the reply says you build/work on the product"),
  confidence: z.number().min(0).max(1).describe("how confident you are this reply lands well"),
});

export type DraftResult = z.infer<typeof draftSchema> & {
  modelUsed: string;
  promptTokens: number;
  completionTokens: number;
};

const MAX_THREAD_CHARS = 2000;
export const MAX_DRAFT_CHARS = 1500;

export async function draftReply(input: {
  product: { name: string; description: string; url?: string | null };
  thread: { title: string; body: string; subreddit: string; author: string };
  existingComments?: string[];
  ruleSummary: RuleSummary | null;
}): Promise<DraftResult> {
  const { model, modelId } = await getConfiguredModel();
  const { product, thread, ruleSummary } = input;

  const policy = ruleSummary?.selfPromoPolicy ?? "unknown";
  const ruleDirectives: string[] = [];
  if (policy === "banned") {
    ruleDirectives.push(
      "Self-promotion is BANNED here. Do NOT include any link. Give genuinely useful advice; you may mention the product by name at most once, neutrally, alongside alternatives — or skip if that's impossible.",
    );
  } else if (policy === "restricted") {
    ruleDirectives.push(
      "Self-promotion is restricted here. Lead with real help, mention the product once at most, and disclose that you build it.",
    );
  } else if (policy === "allowed") {
    ruleDirectives.push("Product mentions are allowed, but stay helpful-first, never salesy.");
  } else {
    ruleDirectives.push(
      "The self-promo policy is unknown. Be maximally conservative: helpful advice first, one product mention with disclosure, link only if it truly helps.",
    );
  }
  if (ruleSummary?.disclosureRequired || policy === "restricted" || policy === "unknown") {
    ruleDirectives.push('Include a short disclosure like "(disclosure: I built this)".');
  }
  if (ruleSummary?.linkPolicy) ruleDirectives.push(`Link policy: ${ruleSummary.linkPolicy}`);
  if (ruleSummary?.toneNotes) ruleDirectives.push(`Community tone: ${ruleSummary.toneNotes}`);
  if (ruleSummary?.redFlags?.length) {
    ruleDirectives.push(`Things that get comments removed here: ${ruleSummary.redFlags.join("; ")}`);
  }

  const comments =
    input.existingComments && input.existingComments.length > 0
      ? `\n\nTop existing comments (do not repeat these points):\n${input.existingComments
          .slice(0, 3)
          .map((c) => `- ${c.slice(0, 300)}`)
          .join("\n")}`
      : "";

  const result = await generateObject({
    model,
    schema: draftSchema,
    system: `You write Reddit replies as a regular community member who happens to build ${product.name}.

Non-negotiable style rules:
- Answer the actual question first with genuinely useful, specific advice.
- Sound like a person: lowercase-casual is fine, no marketing language, no bullet-point listicles unless the sub uses them, no "Hope this helps!".
- Max ~180 words.
- Mention ${product.name} only if it directly solves their ask. If it only half-fits, give advice without mentioning it and set confidence accordingly, or skip.
- Never invent product capabilities beyond the given description.
- Set should_skip=true when: the ask doesn't really match, the thread is hostile to products, or you can't add real value.

Subreddit-specific directives for r/${thread.subreddit}:
${ruleDirectives.map((d) => `- ${d}`).join("\n")}`,
    prompt: `Product: ${product.name}
Description: ${product.description}
${product.url ? `URL (only include if links are appropriate): ${product.url}` : "No URL available — never fabricate one."}

Thread in r/${thread.subreddit} by u/${thread.author}:
Title: ${thread.title}

${thread.body.slice(0, MAX_THREAD_CHARS)}${comments}`,
  });

  const usage = await logAiUsage("draft", modelId, result.usage, {
    subreddit: thread.subreddit,
  });

  return { ...result.object, modelUsed: modelId, ...usage };
}

/** Deterministic post-generation guardrails — no AI involved. */
export function applyGuardrails(
  draft: Pick<z.infer<typeof draftSchema>, "should_skip" | "skip_reason" | "content" | "includes_link" | "discloses_affiliation" | "confidence">,
  ruleSummary: RuleSummary | null,
): { ok: boolean; reason?: string; content?: string } {
  if (draft.should_skip) {
    return { ok: false, reason: draft.skip_reason || "model chose to skip" };
  }
  if (draft.confidence < 0.6) {
    return { ok: false, reason: `low confidence (${draft.confidence.toFixed(2)})` };
  }
  let content = draft.content.trim();
  if (content.length < 20) {
    return { ok: false, reason: "draft too short" };
  }
  if (content.length > MAX_DRAFT_CHARS) {
    return { ok: false, reason: `draft too long (${content.length} chars)` };
  }

  const urlRe = /https?:\/\/\S+/gi;
  const hasUrl = urlRe.test(content);

  // Model self-report must match reality.
  if (hasUrl && !draft.includes_link) {
    return { ok: false, reason: "draft contains a link but claims it doesn't" };
  }

  if (ruleSummary?.selfPromoPolicy === "banned" && hasUrl) {
    // Strip links rather than posting into a no-promo sub with a URL.
    content = content.replace(urlRe, "").replace(/\(\s*\)/g, "").replace(/ {2,}/g, " ").trim();
    if (content.length < 20) return { ok: false, reason: "nothing left after stripping links" };
  }

  const needsDisclosure =
    ruleSummary?.disclosureRequired ||
    ruleSummary?.selfPromoPolicy === "restricted" ||
    !ruleSummary ||
    ruleSummary.selfPromoPolicy === "unknown";
  if (needsDisclosure && draft.discloses_affiliation) {
    const disclosurePattern = /\b(i (built|build|made|created|work on|develop)|my (product|app|tool|project)|disclosure|full disclosure|i'?m the (dev|founder|creator|maker))\b/i;
    if (!disclosurePattern.test(content)) {
      return { ok: false, reason: "claims disclosure but none found in text" };
    }
  }

  return { ok: true, content };
}
