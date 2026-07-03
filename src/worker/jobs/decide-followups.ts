import { eq } from "drizzle-orm";
import { db, tables } from "@/db";
import { decideFollowup, followupHeuristic } from "@/lib/ai/followup";
import { audit } from "@/lib/audit";
import { getSetting } from "@/lib/settings";
import { QUEUES, type JobDefinition } from "./types";

export type DecideFollowupsPayload = { incomingReplyId: string };

export const decideFollowupsJob: JobDefinition<DecideFollowupsPayload> = {
  name: QUEUES.decideFollowups,
  handler: async (jobs, boss) => {
    for (const job of jobs) {
      const { incomingReplyId } = job.data;
      const reply = await db.query.incomingReplies.findFirst({
        where: eq(tables.incomingReplies.id, incomingReplyId),
      });
      if (!reply || reply.status !== "new") continue;

      const ignore = async (reason: string) => {
        await db
          .update(tables.incomingReplies)
          .set({ status: "ignored", needsFollowup: false, followupReason: reason, updatedAt: new Date() })
          .where(eq(tables.incomingReplies.id, incomingReplyId));
      };

      const ourPost = await db.query.postedContent.findFirst({
        where: eq(tables.postedContent.id, reply.postedContentId),
      });
      if (!ourPost) {
        await ignore("parent posted_content missing");
        continue;
      }
      // Depth cap: never follow up on a follow-up thread.
      if (ourPost.kind === "followup") {
        await ignore("max one follow-up per thread");
        continue;
      }

      // Free heuristic before any AI spend.
      if (followupHeuristic(reply.body) === "ignore") {
        await ignore("heuristic: reaction/thanks, no question");
        continue;
      }

      const ai = await getSetting("ai_provider");
      if (!ai?.model) {
        await ignore("AI not configured");
        continue;
      }

      const [product, opp] = await Promise.all([
        db.query.products.findFirst({ where: eq(tables.products.id, ourPost.productId) }),
        ourPost.opportunityId
          ? db.query.opportunities.findFirst({
              where: eq(tables.opportunities.id, ourPost.opportunityId),
            })
          : Promise.resolve(undefined),
      ]);
      if (!product) {
        await ignore("product missing");
        continue;
      }

      const decision = await decideFollowup({
        product,
        ourComment: ourPost.content,
        theirReply: { author: reply.author, body: reply.body },
        threadTitle: opp?.title ?? "(thread)",
      });

      if (!decision.warrants_reply || !decision.draft || decision.confidence < 0.6) {
        await db
          .update(tables.incomingReplies)
          .set({
            status: "evaluated",
            needsFollowup: false,
            followupReason: decision.reason,
            updatedAt: new Date(),
          })
          .where(eq(tables.incomingReplies.id, incomingReplyId));
        continue;
      }

      const [draft] = await db
        .insert(tables.drafts)
        .values({
          incomingReplyId,
          content: decision.draft.trim(),
          confidence: decision.confidence,
          modelUsed: decision.modelUsed,
        })
        .returning();

      await db
        .update(tables.incomingReplies)
        .set({
          status: "followup_drafted",
          needsFollowup: true,
          followupReason: decision.reason,
          updatedAt: new Date(),
        })
        .where(eq(tables.incomingReplies.id, incomingReplyId));

      await audit("followup.drafted", {
        entityType: "incoming_reply",
        entityId: incomingReplyId,
        detail: { reason: decision.reason, confidence: decision.confidence },
      });

      // Autopilot posts follow-ups automatically; approval mode leaves them in the queue.
      const autopilot = await getSetting("autopilot");
      if (autopilot?.enabled && product.autopilotEnabled) {
        await db
          .update(tables.drafts)
          .set({ approvedAt: new Date(), approvedByAutopilot: true, updatedAt: new Date() })
          .where(eq(tables.drafts.id, draft.id));
        await boss.send(
          QUEUES.postContent,
          { followupForReplyId: incomingReplyId },
          { singletonKey: `followup-${incomingReplyId}` },
        );
      }
    }
  },
};
