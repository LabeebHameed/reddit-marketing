import { eq } from "drizzle-orm";
import { db, tables } from "@/db";
import { generateKeywordsForProduct } from "@/lib/ai/keywords";
import { audit } from "@/lib/audit";
import { QUEUES, type JobDefinition } from "./types";

export type GenerateKeywordsPayload = { productId: string };

export const generateKeywordsJob: JobDefinition<GenerateKeywordsPayload> = {
  name: QUEUES.generateKeywords,
  handler: async (jobs, boss) => {
    for (const job of jobs) {
      const { productId } = job.data;
      const product = await db.query.products.findFirst({
        where: eq(tables.products.id, productId),
      });
      if (!product) continue;

      const generated = await generateKeywordsForProduct(product);

      const rows = [
        ...generated.matchPhrases.map((k) => ({
          productId,
          phrase: k.phrase.toLowerCase().trim(),
          kind: "match_phrase" as const,
          weight: k.weight,
          source: "ai" as const,
        })),
        ...generated.searchQueries.map((q) => ({
          productId,
          phrase: q.toLowerCase().trim(),
          kind: "search_query" as const,
          weight: 1,
          source: "ai" as const,
        })),
        ...generated.negativeKeywords.map((n) => ({
          productId,
          phrase: n.toLowerCase().trim(),
          kind: "negative" as const,
          weight: 1,
          source: "ai" as const,
        })),
      ].filter((r) => r.phrase.length > 1);

      if (rows.length > 0) {
        await db.insert(tables.keywords).values(rows).onConflictDoNothing();
      }

      await audit("keywords.generated", {
        entityType: "product",
        entityId: productId,
        detail: {
          matchPhrases: generated.matchPhrases.length,
          searchQueries: generated.searchQueries.length,
          negatives: generated.negativeKeywords.length,
        },
      });

      // Keywords exist now; go find where to use them.
      await boss.send(QUEUES.discoverSubreddits, { productId });
    }
  },
};
