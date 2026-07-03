import { and, eq } from "drizzle-orm";
import { db, tables } from "@/db";
import { audit } from "@/lib/audit";
import { ingestPosts, loadPrefilterKeywords } from "@/lib/discovery/funnel";
import { redditClientFromSettings } from "@/lib/reddit/client";
import { QUEUES, type JobDefinition } from "./types";

const MAX_QUERIES_PER_PRODUCT = 4;

/**
 * Hourly supplementary source: Reddit's own search (weaker than /new polling,
 * but reaches subreddits we don't monitor yet).
 */
export const searchRedditJob: JobDefinition = {
  name: QUEUES.searchReddit,
  cron: "15 * * * *",
  handler: async () => {
    const products = await db.query.products.findMany({
      where: eq(tables.products.isActive, true),
    });
    if (products.length === 0) return;

    const client = await redditClientFromSettings();
    let totalInserted = 0;

    for (const product of products) {
      const queries = await db.query.keywords.findMany({
        where: and(
          eq(tables.keywords.productId, product.id),
          eq(tables.keywords.kind, "search_query"),
          eq(tables.keywords.isActive, true),
        ),
        limit: MAX_QUERIES_PER_PRODUCT,
      });
      if (queries.length === 0) continue;

      const keywords = await loadPrefilterKeywords(product.id);
      if (keywords.length === 0) continue;

      for (const q of queries) {
        try {
          const posts = await client.searchPosts(q.phrase, { sort: "new", time: "day", limit: 25 });
          const stats = await ingestPosts({
            productId: product.id,
            keywords,
            posts,
            ownUsername: client.username,
            via: "search",
          });
          totalInserted += stats.inserted;
        } catch (err) {
          console.error(`[search-reddit] query "${q.phrase}" failed`, err);
        }
      }
    }

    if (totalInserted > 0) {
      await audit("discovery.search_completed", { detail: { inserted: totalInserted } });
    }
  },
};
