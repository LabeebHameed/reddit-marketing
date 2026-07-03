/**
 * Pure keyword prefilter — the free stage of the discovery funnel.
 * Kills the vast majority of fetched posts before any AI is involved.
 */

export type PrefilterKeyword = { phrase: string; weight: number; kind: "match_phrase" | "negative" };

export type PrefilterResult = {
  score: number;
  matched: string[];
  passed: boolean;
};

const QUESTION_SIGNALS = [
  "recommend",
  "recommendation",
  "suggest",
  "suggestion",
  "looking for",
  "any app",
  "any tool",
  "any service",
  "what do you use",
  "how do you",
  "is there a",
  "alternatives to",
  "help me find",
  "advice",
];

const MIN_BODY_LENGTH = 40;
export const DEFAULT_PREFILTER_THRESHOLD = 1.0;

/** Escapes regex metacharacters in a phrase. */
function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Word-boundary, case-insensitive containment check. */
export function containsPhrase(text: string, phrase: string): boolean {
  const p = phrase.trim();
  if (!p) return false;
  const re = new RegExp(`(^|\\W)${escapeRegex(p.toLowerCase())}($|\\W)`, "i");
  return re.test(text);
}

export function prefilter(
  post: { title: string; body: string },
  keywords: PrefilterKeyword[],
  threshold: number = DEFAULT_PREFILTER_THRESHOLD,
): PrefilterResult {
  const text = `${post.title}\n${post.body}`.toLowerCase();
  const matched: string[] = [];
  let score = 0;

  for (const kw of keywords) {
    if (!containsPhrase(text, kw.phrase)) continue;
    if (kw.kind === "negative") {
      // A single negative match disqualifies hard.
      score -= 10;
      matched.push(`-${kw.phrase}`);
    } else {
      score += kw.weight;
      matched.push(kw.phrase);
    }
  }

  // No positive keyword at all → never pass, regardless of signals.
  if (!matched.some((m) => !m.startsWith("-"))) {
    return { score: 0, matched, passed: false };
  }

  // Question-intent bonus: posts asking for help are what we want.
  const signalHits = QUESTION_SIGNALS.filter((s) => text.includes(s)).length;
  score += Math.min(signalHits, 3) * 0.5;
  if (post.title.includes("?") || post.body.includes("?")) score += 0.25;

  // Very short posts rarely have enough context to reply usefully.
  if (post.body.trim().length < MIN_BODY_LENGTH && !post.title.includes("?")) {
    score -= 0.5;
  }

  return { score, matched, passed: score >= threshold };
}
