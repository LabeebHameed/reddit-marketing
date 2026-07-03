import { and, eq } from "drizzle-orm";
import { db, tables } from "@/db";
import { rankSubreddits, type SubredditCandidate } from "@/lib/ai/subreddit-rank";
import { audit } from "@/lib/audit";
import { redditClientFromSettings } from "@/lib/reddit/client";
import { QUEUES, type JobDefinition } from "./types";

export type DiscoverSubredditsPayload = { productId: string };

const MIN_SUBSCRIBERS = 2000;
const MIN_RELEVANCE = 0.5;
const MAX_LINKED_SUBS = 15;

export const discoverSubredditsJob: JobDefinition<DiscoverSubredditsPayload> = {
  name: QUEUES.discoverSubreddits,
  handler: async (jobs, boss) => {
    for (const job of jobs) {
      const { productId } = job.data;
      const product = await db.query.products.findFirst({
        where: eq(tables.products.id, productId),
      });
      if (!product || !product.isActive) continue;

      const searchQueries = await db.query.keywords.findMany({
        where: and(
          eq(tables.keywords.productId, productId),
          eq(tables.keywords.kind, "search_query"),
          eq(tables.keywords.isActive, true),
        ),
      });

      const client = await redditClientFromSettings();

      // Collect candidates from subreddit search over product name + search queries.
      const queries = [product.name, ...searchQueries.map((k) => k.phrase)].slice(0, 6);
      const candidateMap = new Map<string, SubredditCandidate>();
      for (const q of queries) {
        try {
          const found = await client.searchSubreddits(q, 15);
          for (const s of found) {
            if (s.over18 || s.subreddit_type !== "public") continue;
            if ((s.subscribers ?? 0) < MIN_SUBSCRIBERS) continue;
            candidateMap.set(s.display_name.toLowerCase(), {
              name: s.display_name.toLowerCase(),
              title: s.title ?? "",
              description: s.public_description ?? "",
              subscribers: s.subscribers ?? 0,
            });
          }
        } catch (err) {
          console.error(`[discover-subreddits] search "${q}" failed`, err);
        }
      }

      if (candidateMap.size === 0) {
        await audit("subreddits.discovery_empty", { entityType: "product", entityId: productId });
        continue;
      }

      // One AI call to rank all candidates.
      const scores = await rankSubreddits(product, [...candidateMap.values()]);

      const kept = [...candidateMap.values()]
        .map((c) => ({ ...c, relevance: scores.get(c.name) ?? 0 }))
        .filter((c) => c.relevance >= MIN_RELEVANCE)
        .sort((a, b) => b.relevance - a.relevance)
        .slice(0, MAX_LINKED_SUBS);

      for (const c of kept) {
        const [sub] = await db
          .insert(tables.subreddits)
          .values({
            name: c.name,
            title: c.title,
            subscribers: c.subscribers,
          })
          .onConflictDoUpdate({
            target: tables.subreddits.name,
            set: { subscribers: c.subscribers, title: c.title, updatedAt: new Date() },
          })
          .returning();

        await db
          .insert(tables.productSubreddits)
          .values({
            productId,
            subredditId: sub.id,
            relevanceScore: c.relevance,
            source: "ai_discovery",
          })
          .onConflictDoNothing();

        // Fetch + summarize rules when missing or stale (>30 days).
        const stale =
          !sub.rulesFetchedAt ||
          Date.now() - sub.rulesFetchedAt.getTime() > 30 * 24 * 3600 * 1000;
        if (stale) {
          await boss.send(QUEUES.fetchSubRules, { subredditId: sub.id });
        }
      }

      await audit("subreddits.discovered", {
        entityType: "product",
        entityId: productId,
        detail: { candidates: candidateMap.size, kept: kept.map((k) => k.name) },
      });
    }
  },
};
