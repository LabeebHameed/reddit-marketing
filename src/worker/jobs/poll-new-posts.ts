import { and, eq, inArray } from "drizzle-orm";
import { db, tables } from "@/db";
import { audit } from "@/lib/audit";
import { ingestPosts, loadPrefilterKeywords } from "@/lib/discovery/funnel";
import { redditClientFromSettings } from "@/lib/reddit/client";
import { RedditApiError } from "@/lib/reddit/errors";
import { QUEUES, type JobDefinition } from "./types";

/**
 * Cron sweep: fetches /new once per monitored subreddit and runs the posts
 * through every active product's prefilter. Dedup is handled by the DB.
 */
export const pollNewPostsJob: JobDefinition = {
  name: QUEUES.pollNewPosts,
  cron: "*/10 * * * *",
  handler: async () => {
    // All active product ↔ monitored sub links, grouped by subreddit.
    const links = await db
      .select({
        productId: tables.productSubreddits.productId,
        subredditId: tables.subreddits.id,
        subName: tables.subreddits.name,
        subStatus: tables.subreddits.status,
        backedOffUntil: tables.subreddits.backedOffUntil,
      })
      .from(tables.productSubreddits)
      .innerJoin(tables.subreddits, eq(tables.productSubreddits.subredditId, tables.subreddits.id))
      .innerJoin(tables.products, eq(tables.productSubreddits.productId, tables.products.id))
      .where(
        and(eq(tables.productSubreddits.isMonitored, true), eq(tables.products.isActive, true)),
      );

    if (links.length === 0) return;

    // Auto-expire backoffs.
    const expiredBackoffs = links.filter(
      (l) => l.subStatus === "backed_off" && l.backedOffUntil && l.backedOffUntil < new Date(),
    );
    if (expiredBackoffs.length > 0) {
      await db
        .update(tables.subreddits)
        .set({ status: "active", backedOffUntil: null })
        .where(inArray(tables.subreddits.id, [...new Set(expiredBackoffs.map((l) => l.subredditId))]));
      for (const l of expiredBackoffs) l.subStatus = "active";
    }

    const bySub = new Map<string, { subredditId: string; productIds: string[] }>();
    for (const l of links) {
      if (l.subStatus !== "active") continue;
      const entry = bySub.get(l.subName) ?? { subredditId: l.subredditId, productIds: [] };
      entry.productIds.push(l.productId);
      bySub.set(l.subName, entry);
    }
    if (bySub.size === 0) return;

    const client = await redditClientFromSettings();
    const keywordCache = new Map<string, Awaited<ReturnType<typeof loadPrefilterKeywords>>>();
    let totalInserted = 0;

    for (const [subName, { subredditId, productIds }] of bySub) {
      let posts;
      try {
        posts = await client.newPosts(subName, { limit: 50 });
      } catch (err) {
        if (err instanceof RedditApiError && err.code === "SUBREDDIT_BANNED") {
          await db
            .update(tables.subreddits)
            .set({ status: "blocked", updatedAt: new Date() })
            .where(eq(tables.subreddits.id, subredditId));
          continue;
        }
        console.error(`[poll-new-posts] r/${subName} failed`, err);
        continue;
      }

      for (const productId of productIds) {
        let keywords = keywordCache.get(productId);
        if (!keywords) {
          keywords = await loadPrefilterKeywords(productId);
          keywordCache.set(productId, keywords);
        }
        if (keywords.length === 0) continue;

        const stats = await ingestPosts({
          productId,
          keywords,
          posts,
          subredditIdByName: new Map([[subName, subredditId]]),
          ownUsername: client.username,
          via: "poll_new",
        });
        totalInserted += stats.inserted;
      }

      await db
        .update(tables.subreddits)
        .set({
          lastPolledAt: new Date(),
          lastSeenFullname: posts[0]?.name ?? null,
        })
        .where(eq(tables.subreddits.id, subredditId));
    }

    if (totalInserted > 0) {
      await audit("discovery.poll_completed", {
        detail: { subreddits: bySub.size, inserted: totalInserted },
      });
    }
  },
};
