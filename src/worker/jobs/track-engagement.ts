import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { db, tables } from "@/db";
import { audit } from "@/lib/audit";
import { redditClientFromSettings } from "@/lib/reddit/client";
import type { RedditComment, RedditPost } from "@/lib/reddit/types";
import { QUEUES, type JobDefinition } from "./types";

const TIER0_INTERVAL_MIN = 15;
const TIER1_INTERVAL_HOURS = 6;
const BACKOFF_REMOVALS_30D = 2;
const BACKOFF_DAYS = 30;

/** Extracts (articleId, commentId) from a comment permalink. */
export function parseCommentPermalink(permalink: string): { article: string; comment: string } | null {
  const m = /\/comments\/([a-z0-9]+)\/[^/]*\/([a-z0-9]+)/i.exec(permalink);
  return m ? { article: m[1], comment: m[2] } : null;
}

export const trackEngagementJob: JobDefinition = {
  name: QUEUES.trackEngagement,
  cron: "*/15 * * * *",
  handler: async (jobs, boss) => {
    const now = new Date();

    // Promote tiers by age first (0 → 1 → 2).
    await db.execute(sql`
      update posted_content set tracking_tier = 1
      where tracking_tier = 0 and posted_at < now() - interval '24 hours'
    `);
    await db.execute(sql`
      update posted_content set tracking_tier = 2
      where tracking_tier < 2 and posted_at < now() - interval '7 days'
    `);

    const due = await db.query.postedContent.findMany({
      where: and(
        eq(tables.postedContent.isDryRun, false),
        eq(tables.postedContent.isDeletedByUs, false),
        or(
          and(
            eq(tables.postedContent.trackingTier, 0),
            or(
              isNull(tables.postedContent.lastTrackedAt),
              lt(
                tables.postedContent.lastTrackedAt,
                new Date(now.getTime() - TIER0_INTERVAL_MIN * 60_000),
              ),
            ),
          ),
          and(
            eq(tables.postedContent.trackingTier, 1),
            or(
              isNull(tables.postedContent.lastTrackedAt),
              lt(
                tables.postedContent.lastTrackedAt,
                new Date(now.getTime() - TIER1_INTERVAL_HOURS * 3600_000),
              ),
            ),
          ),
        ),
      ),
      limit: 100,
    });
    if (due.length === 0) return;

    const client = await redditClientFromSettings();

    // One batch hydration call for scores + removal signals.
    const things = await client.info(due.map((d) => d.redditFullname));
    const byFullname = new Map(things.map((t) => [t.name, t]));

    for (const row of due) {
      const thing = byFullname.get(row.redditFullname) as (RedditComment & RedditPost) | undefined;
      const updates: Partial<typeof tables.postedContent.$inferInsert> = {
        lastTrackedAt: now,
        updatedAt: now,
      };

      let removed = false;
      if (!thing) {
        removed = true; // no longer resolvable → deleted/removed
      } else {
        updates.score = thing.score ?? row.score;
        const body = "body" in thing ? thing.body : undefined;
        removed =
          Boolean(thing.banned_by) ||
          body === "[removed]" ||
          Boolean((thing as RedditPost).removed_by_category);
      }

      if (removed && !row.isRemoved) {
        updates.isRemoved = true;
        updates.removalDetectedAt = now;
        updates.trackingTier = 2;
        await db
          .update(tables.subreddits)
          .set({ removalCount: sql`${tables.subreddits.removalCount} + 1`, updatedAt: now })
          .where(eq(tables.subreddits.id, row.subredditId));
        await audit("post.removed_by_mods", {
          entityType: "posted_content",
          entityId: row.id,
          detail: { fullname: row.redditFullname },
        });

        // Back off subreddits that keep removing us.
        const [{ count }] = await db
          .select({ count: sql<number>`count(*)::int` })
          .from(tables.postedContent)
          .where(
            and(
              eq(tables.postedContent.subredditId, row.subredditId),
              eq(tables.postedContent.isRemoved, true),
              sql`${tables.postedContent.removalDetectedAt} > now() - interval '30 days'`,
            ),
          );
        if (count + 1 >= BACKOFF_REMOVALS_30D) {
          await db
            .update(tables.subreddits)
            .set({
              status: "backed_off",
              backedOffUntil: new Date(now.getTime() + BACKOFF_DAYS * 24 * 3600_000),
              updatedAt: now,
            })
            .where(
              and(
                eq(tables.subreddits.id, row.subredditId),
                eq(tables.subreddits.status, "active"),
              ),
            );
          await audit("sub.backed_off", {
            entityType: "subreddit",
            entityId: row.subredditId,
            detail: { removals30d: count + 1, until: BACKOFF_DAYS + " days" },
          });
        }
      }

      await db.update(tables.postedContent).set(updates).where(eq(tables.postedContent.id, row.id));

      // Reply detection: only for live comments still in active tracking.
      if (removed || row.kind === "submission" || !row.permalink) continue;
      const ids = parseCommentPermalink(row.permalink);
      if (!ids) continue;

      let thread: RedditComment[];
      try {
        thread = await client.commentThread(ids.article, ids.comment);
      } catch {
        continue;
      }

      const directReplies = thread.filter((c) => c.parent_id === row.redditFullname);
      let newReplies = 0;
      for (const reply of directReplies) {
        if (reply.author?.toLowerCase() === client.username.toLowerCase()) continue;
        if (reply.author === "[deleted]" || reply.body === "[removed]") continue;
        const inserted = await db
          .insert(tables.incomingReplies)
          .values({
            postedContentId: row.id,
            redditFullname: reply.name,
            author: reply.author,
            body: reply.body,
            redditCreatedAt: new Date(reply.created_utc * 1000),
          })
          .onConflictDoNothing()
          .returning({ id: tables.incomingReplies.id });
        if (inserted.length > 0) {
          newReplies++;
          await boss.send(QUEUES.decideFollowups, { incomingReplyId: inserted[0].id });
        }
      }
      if (newReplies > 0 || directReplies.length !== row.replyCount) {
        await db
          .update(tables.postedContent)
          .set({ replyCount: directReplies.length })
          .where(eq(tables.postedContent.id, row.id));
      }
    }
  },
};
