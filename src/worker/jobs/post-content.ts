import { randomUUID } from "crypto";
import { eq } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { db, tables } from "@/db";
import { audit } from "@/lib/audit";
import { loadThrottleState } from "@/lib/posting/state";
import { canPostNow } from "@/lib/posting/throttle";
import { RedditClient, redditClientFromSettings } from "@/lib/reddit/client";
import { RedditApiError } from "@/lib/reddit/errors";
import { getSetting, getThrottles, isDryRun, isPostingPaused, setSetting } from "@/lib/settings";
import { QUEUES, type JobDefinition } from "./types";

export type PostContentPayload = { opportunityId?: string; followupForReplyId?: string };

type PostContext = {
  boss: PgBoss;
  dryRun: boolean;
  client: RedditClient | null;
  ownUsername: string;
};

async function buildContext(boss: PgBoss): Promise<PostContext> {
  const dryRun = await isDryRun();
  if (dryRun) {
    const creds = await getSetting("reddit_credentials");
    return { boss, dryRun, client: null, ownUsername: creds?.username ?? "" };
  }
  const client = await redditClientFromSettings();
  return { boss, dryRun, client, ownUsername: client.username };
}

async function reschedule(
  ctx: PostContext,
  payload: PostContentPayload,
  retryAt: Date,
  reason: string,
) {
  const key = payload.opportunityId ?? payload.followupForReplyId ?? "unknown";
  const delaySec = Math.max(60, Math.ceil((retryAt.getTime() - Date.now()) / 1000));
  await ctx.boss.sendAfter(QUEUES.postContent, payload, { singletonKey: `retry-${key}` }, delaySec);
  await audit("post.rescheduled", {
    entityType: payload.opportunityId ? "opportunity" : "incoming_reply",
    entityId: key,
    detail: { reason, retryAt: retryAt.toISOString() },
  });
}

async function handleAuthFailure(ctx: PostContext, payload: PostContentPayload, message: string) {
  await setSetting("posting_paused", {
    paused: true,
    reason: "Reddit authentication failed — check credentials (2FA breaks the password grant).",
  });
  await reschedule(ctx, payload, new Date(Date.now() + 30 * 60_000), "auth failed; posting paused");
  await audit("post.auth_failed", { detail: { message } });
}

// ---------------- opportunity replies ----------------

async function postOpportunity(ctx: PostContext, opportunityId: string) {
  const opp = await db.query.opportunities.findFirst({
    where: eq(tables.opportunities.id, opportunityId),
  });
  if (!opp || opp.status !== "queued") return;

  const failOpportunity = async (
    code: RedditApiError["code"],
    message: string,
    status: "failed" | "expired" | "skipped" = "failed",
  ) => {
    await db
      .update(tables.opportunities)
      .set({ status, skipReason: message, updatedAt: new Date() })
      .where(eq(tables.opportunities.id, opportunityId));
    await db.insert(tables.postErrors).values({
      opportunityId,
      subredditId: opp.subredditId,
      errorCode: code,
      rawResponse: { message },
    });
  };

  const [draft, sub] = await Promise.all([
    db.query.drafts.findFirst({ where: eq(tables.drafts.opportunityId, opportunityId) }),
    db.query.subreddits.findFirst({ where: eq(tables.subreddits.id, opp.subredditId) }),
  ]);
  if (!draft?.approvedAt || !sub) {
    await failOpportunity("UNKNOWN", "queued without an approved draft", "skipped");
    return;
  }
  const content = draft.contentEdited?.trim() || draft.content;

  const throttles = await getThrottles();
  const state = await loadThrottleState({
    subredditId: opp.subredditId,
    threadRootFullname: opp.redditFullname,
    threadAuthor: opp.author,
    ownUsername: ctx.ownUsername,
    subStatus: sub.status,
  });
  const decision = canPostNow(state, throttles, new Date(), opportunityId);
  if (!decision.allowed) {
    if (decision.retryAt) {
      await reschedule(ctx, { opportunityId }, decision.retryAt, decision.reason);
    } else {
      await failOpportunity("UNKNOWN", `throttle: ${decision.reason}`, "skipped");
    }
    return;
  }

  if (ctx.dryRun) {
    await db.insert(tables.postedContent).values({
      opportunityId,
      draftId: draft.id,
      productId: opp.productId,
      subredditId: opp.subredditId,
      kind: "comment",
      redditFullname: `dryrun_${randomUUID()}`,
      redditParentFullname: opp.redditFullname,
      permalink: opp.permalink,
      content,
      postedAt: new Date(),
      isDryRun: true,
      trackingTier: 2,
    });
    await db
      .update(tables.opportunities)
      .set({ status: "posted", updatedAt: new Date() })
      .where(eq(tables.opportunities.id, opportunityId));
    await audit("post.dry_run", {
      entityType: "opportunity",
      entityId: opportunityId,
      detail: { subreddit: sub.name, content },
    });
    return;
  }

  try {
    const comment = await ctx.client!.comment(opp.redditFullname, content);
    await db.insert(tables.postedContent).values({
      opportunityId,
      draftId: draft.id,
      productId: opp.productId,
      subredditId: opp.subredditId,
      kind: "comment",
      redditFullname: comment.name,
      redditParentFullname: opp.redditFullname,
      permalink: `https://reddit.com${comment.permalink}`,
      content,
      postedAt: new Date(),
      score: 1,
    });
    await db
      .update(tables.opportunities)
      .set({ status: "posted", updatedAt: new Date() })
      .where(eq(tables.opportunities.id, opportunityId));
    await audit("post.published", {
      entityType: "opportunity",
      entityId: opportunityId,
      detail: { subreddit: sub.name, fullname: comment.name },
    });
  } catch (err) {
    if (!(err instanceof RedditApiError)) {
      await failOpportunity("UNKNOWN", err instanceof Error ? err.message : "unknown error");
      return;
    }
    switch (err.code) {
      case "RATELIMIT":
        await reschedule(
          ctx,
          { opportunityId },
          new Date(Date.now() + ((err.retryAfterMinutes ?? 5) + 2) * 60_000),
          `reddit ratelimit: ${err.message}`,
        );
        break;
      case "THREAD_LOCKED":
      case "DELETED_PARENT":
        await failOpportunity(err.code, err.message, "expired");
        break;
      case "SUBREDDIT_BANNED":
        await db
          .update(tables.subreddits)
          .set({ status: "banned", updatedAt: new Date() })
          .where(eq(tables.subreddits.id, opp.subredditId));
        await failOpportunity(err.code, err.message);
        await audit("sub.banned_detected", {
          entityType: "subreddit",
          entityId: opp.subredditId,
          detail: { name: sub.name },
        });
        break;
      case "AUTH_FAILED":
        await handleAuthFailure(ctx, { opportunityId }, err.message);
        break;
      case "HTTP_5XX":
        await reschedule(
          ctx,
          { opportunityId },
          new Date(Date.now() + 10 * 60_000),
          `reddit 5xx: ${err.message}`,
        );
        break;
      default:
        await failOpportunity(err.code, err.message);
    }
  }
}

// ---------------- follow-up replies ----------------

async function postFollowup(ctx: PostContext, incomingReplyId: string) {
  const reply = await db.query.incomingReplies.findFirst({
    where: eq(tables.incomingReplies.id, incomingReplyId),
  });
  if (!reply || reply.status !== "followup_drafted") return;

  const abandon = async (reason: string) => {
    await db
      .update(tables.incomingReplies)
      .set({ status: "evaluated", needsFollowup: false, followupReason: reason, updatedAt: new Date() })
      .where(eq(tables.incomingReplies.id, incomingReplyId));
  };

  const [draft, ourPost] = await Promise.all([
    db.query.drafts.findFirst({ where: eq(tables.drafts.incomingReplyId, incomingReplyId) }),
    db.query.postedContent.findFirst({
      where: eq(tables.postedContent.id, reply.postedContentId),
    }),
  ]);
  if (!draft?.approvedAt || !ourPost) {
    await abandon("follow-up draft missing or unapproved");
    return;
  }
  const sub = await db.query.subreddits.findFirst({
    where: eq(tables.subreddits.id, ourPost.subredditId),
  });
  if (!sub) return;
  const content = draft.contentEdited?.trim() || draft.content;

  const throttles = await getThrottles();
  const state = await loadThrottleState({
    subredditId: ourPost.subredditId,
    threadRootFullname: reply.redditFullname,
    threadAuthor: reply.author,
    ownUsername: ctx.ownUsername,
    subStatus: sub.status,
  });
  // Follow-ups are conversation, not promotion: exempt from the per-sub cooldown
  // (we already posted there) but still bounded by daily cap and min gap.
  const decision = canPostNow(
    { ...state, lastPostInSubAt: null },
    throttles,
    new Date(),
    incomingReplyId,
  );
  if (!decision.allowed) {
    if (decision.retryAt) {
      await reschedule(ctx, { followupForReplyId: incomingReplyId }, decision.retryAt, decision.reason);
    } else {
      await abandon(`throttle: ${decision.reason}`);
    }
    return;
  }

  if (ctx.dryRun) {
    const [posted] = await db
      .insert(tables.postedContent)
      .values({
        parentPostedId: ourPost.id,
        draftId: draft.id,
        productId: ourPost.productId,
        subredditId: ourPost.subredditId,
        kind: "followup",
        redditFullname: `dryrun_${randomUUID()}`,
        redditParentFullname: reply.redditFullname,
        permalink: ourPost.permalink,
        content,
        postedAt: new Date(),
        isDryRun: true,
        trackingTier: 2,
      })
      .returning();
    await db
      .update(tables.incomingReplies)
      .set({ status: "followup_posted", followupPostedId: posted.id, updatedAt: new Date() })
      .where(eq(tables.incomingReplies.id, incomingReplyId));
    await audit("followup.dry_run", {
      entityType: "incoming_reply",
      entityId: incomingReplyId,
      detail: { content },
    });
    return;
  }

  try {
    const comment = await ctx.client!.comment(reply.redditFullname, content);
    const [posted] = await db
      .insert(tables.postedContent)
      .values({
        parentPostedId: ourPost.id,
        draftId: draft.id,
        productId: ourPost.productId,
        subredditId: ourPost.subredditId,
        kind: "followup",
        redditFullname: comment.name,
        redditParentFullname: reply.redditFullname,
        permalink: `https://reddit.com${comment.permalink}`,
        content,
        postedAt: new Date(),
        score: 1,
      })
      .returning();
    await db
      .update(tables.incomingReplies)
      .set({ status: "followup_posted", followupPostedId: posted.id, updatedAt: new Date() })
      .where(eq(tables.incomingReplies.id, incomingReplyId));
    await audit("followup.published", {
      entityType: "incoming_reply",
      entityId: incomingReplyId,
      detail: { fullname: comment.name },
    });
  } catch (err) {
    if (err instanceof RedditApiError && err.code === "RATELIMIT") {
      await reschedule(
        ctx,
        { followupForReplyId: incomingReplyId },
        new Date(Date.now() + ((err.retryAfterMinutes ?? 5) + 2) * 60_000),
        `reddit ratelimit: ${err.message}`,
      );
    } else if (err instanceof RedditApiError && err.code === "AUTH_FAILED") {
      await handleAuthFailure(ctx, { followupForReplyId: incomingReplyId }, err.message);
    } else {
      const message = err instanceof Error ? err.message : "unknown error";
      await db.insert(tables.postErrors).values({
        subredditId: ourPost.subredditId,
        errorCode: err instanceof RedditApiError ? err.code : "UNKNOWN",
        rawResponse: { message, followupForReplyId: incomingReplyId },
      });
      await abandon(`post failed: ${message}`);
    }
  }
}

export const postContentJob: JobDefinition<PostContentPayload> = {
  name: QUEUES.postContent,
  // Writes must never blind-retry: a timeout after Reddit accepted the comment
  // would double-post. Failures are handled explicitly above.
  queueOptions: { retryLimit: 0 },
  handler: async (jobs, boss) => {
    for (const job of jobs) {
      const paused = await isPostingPaused();
      if (paused.paused) {
        const ctxLite = { boss } as PostContext;
        await reschedule(
          ctxLite,
          job.data,
          new Date(Date.now() + 30 * 60_000),
          `posting paused: ${paused.reason ?? "unknown"}`,
        );
        continue;
      }

      const ctx = await buildContext(boss);
      if (job.data.opportunityId) {
        await postOpportunity(ctx, job.data.opportunityId);
      } else if (job.data.followupForReplyId) {
        await postFollowup(ctx, job.data.followupForReplyId);
      }
    }
  },
};
