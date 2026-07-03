import { and, eq, gt, isNotNull, sql } from "drizzle-orm";
import { db, tables } from "@/db";
import type { SubredditStatus, ThrottleState } from "./throttle";

/** Loads everything canPostNow() needs from the DB. Dry-run posts don't count. */
export async function loadThrottleState(opts: {
  subredditId: string;
  threadRootFullname: string;
  threadAuthor: string;
  ownUsername: string;
  subStatus: SubredditStatus;
}): Promise<ThrottleState> {
  const since24h = new Date(Date.now() - 24 * 3600_000);
  const notDryRun = eq(tables.postedContent.isDryRun, false);

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(tables.postedContent)
    .where(and(gt(tables.postedContent.postedAt, since24h), notDryRun));

  const [lastPost] = await db
    .select({ postedAt: tables.postedContent.postedAt })
    .from(tables.postedContent)
    .where(notDryRun)
    .orderBy(sql`${tables.postedContent.postedAt} desc`)
    .limit(1);

  const [lastInSub] = await db
    .select({ postedAt: tables.postedContent.postedAt })
    .from(tables.postedContent)
    .where(and(eq(tables.postedContent.subredditId, opts.subredditId), notDryRun))
    .orderBy(sql`${tables.postedContent.postedAt} desc`)
    .limit(1);

  const [existingReply] = await db
    .select({ id: tables.postedContent.id })
    .from(tables.postedContent)
    .where(
      and(
        eq(tables.postedContent.redditParentFullname, opts.threadRootFullname),
        isNotNull(tables.postedContent.redditFullname),
      ),
    )
    .limit(1);

  return {
    postsInLast24h: countRow?.count ?? 0,
    lastPostAt: lastPost?.postedAt ?? null,
    lastPostInSubAt: lastInSub?.postedAt ?? null,
    subStatus: opts.subStatus,
    alreadyRepliedToThread: Boolean(existingReply),
    isOwnThread: opts.threadAuthor.toLowerCase() === opts.ownUsername.toLowerCase(),
  };
}
