import { randomUUID } from "crypto";
import { eq } from "drizzle-orm";
import { db, tables } from "@/db";
import { audit } from "@/lib/audit";
import { loadThrottleState } from "@/lib/posting/state";
import { canPostNow } from "@/lib/posting/throttle";
import { redditClientFromSettings } from "@/lib/reddit/client";
import { RedditApiError } from "@/lib/reddit/errors";
import { getSetting, getThrottles, isDryRun, isPostingPaused, setSetting } from "@/lib/settings";
import { QUEUES, type JobDefinition } from "./types";

export type PostContentPayload = { opportunityId: string };

export const postContentJob: JobDefinition<PostContentPayload> = {
  name: QUEUES.postContent,
  // Writes must never blind-retry: a timeout after Reddit accepted the comment
  // would double-post. Failures are handled explicitly below.
  queueOptions: { retryLimit: 0 },
  handler: async (jobs, boss) => {
    for (const job of jobs) {
      const { opportunityId } = job.data;

      const opp = await db.query.opportunities.findFirst({
        where: eq(tables.opportunities.id, opportunityId),
      });
      if (!opp || opp.status !== "queued") continue;

      const reschedule = async (retryAt: Date, reason: string) => {
        const delaySec = Math.max(60, Math.ceil((retryAt.getTime() - Date.now()) / 1000));
        await boss.sendAfter(
          QUEUES.postContent,
          { opportunityId },
          { singletonKey: `retry-${opportunityId}` },
          delaySec,
        );
        await audit("post.rescheduled", {
          entityType: "opportunity",
          entityId: opportunityId,
          detail: { reason, retryAt: retryAt.toISOString() },
        });
      };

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

      const paused = await isPostingPaused();
      if (paused.paused) {
        await reschedule(new Date(Date.now() + 30 * 60_000), `posting paused: ${paused.reason}`);
        continue;
      }

      const [draft, sub] = await Promise.all([
        db.query.drafts.findFirst({ where: eq(tables.drafts.opportunityId, opportunityId) }),
        db.query.subreddits.findFirst({ where: eq(tables.subreddits.id, opp.subredditId) }),
      ]);
      if (!draft?.approvedAt || !sub) {
        await failOpportunity("UNKNOWN", "queued without an approved draft", "skipped");
        continue;
      }
      const content = draft.contentEdited?.trim() || draft.content;

      // In dry-run mode the pipeline must work without Reddit credentials.
      const dryRun = await isDryRun();
      let client: Awaited<ReturnType<typeof redditClientFromSettings>> | null = null;
      let ownUsername = "";
      if (dryRun) {
        ownUsername = (await getSetting("reddit_credentials"))?.username ?? "";
      } else {
        client = await redditClientFromSettings();
        ownUsername = client.username;
      }

      const throttles = await getThrottles();
      const state = await loadThrottleState({
        subredditId: opp.subredditId,
        threadRootFullname: opp.redditFullname,
        threadAuthor: opp.author,
        ownUsername,
        subStatus: sub.status,
      });

      const decision = canPostNow(state, throttles, new Date(), opportunityId);
      if (!decision.allowed) {
        if (decision.retryAt) {
          await reschedule(decision.retryAt, decision.reason);
        } else {
          // Permanent condition (own thread, already replied, sub not active).
          await failOpportunity("UNKNOWN", `throttle: ${decision.reason}`, "skipped");
        }
        continue;
      }

      if (dryRun) {
        const fakeFullname = `dryrun_${randomUUID()}`;
        await db.insert(tables.postedContent).values({
          opportunityId,
          draftId: draft.id,
          productId: opp.productId,
          subredditId: opp.subredditId,
          kind: "comment",
          redditFullname: fakeFullname,
          redditParentFullname: opp.redditFullname,
          permalink: opp.permalink,
          content,
          postedAt: new Date(),
          isDryRun: true,
          trackingTier: 2, // nothing to track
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
        continue;
      }

      try {
        const comment = await client!.comment(opp.redditFullname, content);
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
          continue;
        }
        switch (err.code) {
          case "RATELIMIT":
            await reschedule(
              new Date(Date.now() + ((err.retryAfterMinutes ?? 5) + 2) * 60_000),
              `reddit ratelimit: ${err.message}`,
            );
            break;
          case "THREAD_LOCKED":
          case "DELETED_PARENT":
            await failOpportunity(err.code, err.message, "expired");
            break;
          case "SUBREDDIT_BANNED": {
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
          }
          case "AUTH_FAILED":
            await setSetting("posting_paused", {
              paused: true,
              reason: "Reddit authentication failed — check credentials (2FA breaks the password grant).",
            });
            await reschedule(new Date(Date.now() + 30 * 60_000), "auth failed; posting paused");
            await audit("post.auth_failed", { detail: { message: err.message } });
            break;
          case "HTTP_5XX":
            await reschedule(new Date(Date.now() + 10 * 60_000), `reddit 5xx: ${err.message}`);
            break;
          default:
            await failOpportunity(err.code, err.message);
        }
      }
    }
  },
};
