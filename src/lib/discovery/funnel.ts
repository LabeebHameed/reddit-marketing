import { and, eq } from "drizzle-orm";
import { db, tables } from "@/db";
import { prefilter, type PrefilterKeyword } from "./prefilter";
import type { RedditPost } from "@/lib/reddit/types";

const MAX_POST_AGE_DAYS = 7;

export async function loadPrefilterKeywords(productId: string): Promise<PrefilterKeyword[]> {
  const rows = await db.query.keywords.findMany({
    where: and(eq(tables.keywords.productId, productId), eq(tables.keywords.isActive, true)),
  });
  return rows
    .filter((k) => k.kind === "match_phrase" || k.kind === "negative")
    .map((k) => ({ phrase: k.phrase, weight: k.weight, kind: k.kind as "match_phrase" | "negative" }));
}

/** Upserts a subreddit row by name, returning its id. */
export async function ensureSubreddit(name: string): Promise<string> {
  const lower = name.toLowerCase();
  const [row] = await db
    .insert(tables.subreddits)
    .values({ name: lower })
    .onConflictDoUpdate({ target: tables.subreddits.name, set: { updatedAt: new Date() } })
    .returning({ id: tables.subreddits.id });
  return row.id;
}

export type FunnelStats = { fetched: number; passed: number; inserted: number };

/**
 * Runs fetched posts through the free prefilter and inserts survivors as
 * `discovered` opportunities. Dedup happens at the DB level
 * (unique product_id + reddit_fullname, ON CONFLICT DO NOTHING).
 */
export async function ingestPosts(opts: {
  productId: string;
  keywords: PrefilterKeyword[];
  posts: RedditPost[];
  subredditIdByName?: Map<string, string>;
  ownUsername: string;
  via: "poll_new" | "search";
}): Promise<FunnelStats> {
  const { productId, keywords, posts, ownUsername, via } = opts;
  const subIds = opts.subredditIdByName ?? new Map<string, string>();
  const stats: FunnelStats = { fetched: posts.length, passed: 0, inserted: 0 };
  const maxAgeMs = MAX_POST_AGE_DAYS * 24 * 3600 * 1000;

  for (const post of posts) {
    if (post.author?.toLowerCase() === ownUsername.toLowerCase()) continue;
    if (post.locked || post.archived || post.over_18) continue;
    if (post.removed_by_category) continue;
    if (Date.now() - post.created_utc * 1000 > maxAgeMs) continue;
    if (post.author === "[deleted]" || post.author === "AutoModerator") continue;

    const result = prefilter({ title: post.title, body: post.selftext ?? "" }, keywords);
    if (!result.passed) continue;
    stats.passed++;

    const subName = post.subreddit.toLowerCase();
    let subredditId = subIds.get(subName);
    if (!subredditId) {
      subredditId = await ensureSubreddit(subName);
      subIds.set(subName, subredditId);
    }

    const inserted = await db
      .insert(tables.opportunities)
      .values({
        productId,
        subredditId,
        redditFullname: post.name,
        kind: "post",
        permalink: `https://reddit.com${post.permalink}`,
        title: post.title,
        body: post.selftext ?? "",
        author: post.author,
        redditCreatedAt: new Date(post.created_utc * 1000),
        matchedKeywords: result.matched,
        prefilterScore: result.score,
        status: "discovered",
        discoveredVia: via,
      })
      .onConflictDoNothing()
      .returning({ id: tables.opportunities.id });

    if (inserted.length > 0) stats.inserted++;
  }

  return stats;
}
