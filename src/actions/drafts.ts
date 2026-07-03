"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, tables } from "@/db";
import { audit } from "@/lib/audit";
import { enqueue } from "@/lib/queue";
import { QUEUES } from "@/worker/jobs/types";

/** Approves a draft (optionally with user edits) and queues it for posting. */
export async function approveDraft(draftId: string, editedContent?: string) {
  const draft = await db.query.drafts.findFirst({ where: eq(tables.drafts.id, draftId) });
  if (!draft || (!draft.opportunityId && !draft.incomingReplyId)) {
    throw new Error("Draft not found");
  }

  await db
    .update(tables.drafts)
    .set({
      contentEdited: editedContent?.trim() || null,
      approvedAt: new Date(),
      approvedByAutopilot: false,
      updatedAt: new Date(),
    })
    .where(eq(tables.drafts.id, draftId));

  if (draft.opportunityId) {
    await db
      .update(tables.opportunities)
      .set({ status: "queued", updatedAt: new Date() })
      .where(eq(tables.opportunities.id, draft.opportunityId));
    await enqueue(
      QUEUES.postContent,
      { opportunityId: draft.opportunityId },
      { singletonKey: draft.opportunityId },
    );
  } else if (draft.incomingReplyId) {
    await enqueue(
      QUEUES.postContent,
      { followupForReplyId: draft.incomingReplyId },
      { singletonKey: `followup-${draft.incomingReplyId}` },
    );
  }

  await audit("draft.approved", { entityType: "draft", entityId: draftId });
  revalidatePath("/queue");
  revalidatePath("/opportunities");
}

export async function regenerateDraft(draftId: string) {
  const draft = await db.query.drafts.findFirst({ where: eq(tables.drafts.id, draftId) });
  if (!draft?.opportunityId) return;
  await enqueue(
    QUEUES.draftContent,
    { opportunityId: draft.opportunityId, regenerate: true },
    { singletonKey: draft.opportunityId },
  );
  await audit("draft.regenerate_requested", { entityType: "draft", entityId: draftId });
  revalidatePath("/queue");
}

export async function rejectDraft(draftId: string, reason = "rejected by user") {
  const draft = await db.query.drafts.findFirst({ where: eq(tables.drafts.id, draftId) });
  if (!draft) return;
  if (draft.opportunityId) {
    await db
      .update(tables.opportunities)
      .set({ status: "skipped", skipReason: reason, updatedAt: new Date() })
      .where(eq(tables.opportunities.id, draft.opportunityId));
  } else if (draft.incomingReplyId) {
    await db
      .update(tables.incomingReplies)
      .set({ status: "ignored", needsFollowup: false, followupReason: reason, updatedAt: new Date() })
      .where(eq(tables.incomingReplies.id, draft.incomingReplyId));
  }
  await audit("draft.rejected", { entityType: "draft", entityId: draftId });
  revalidatePath("/queue");
  revalidatePath("/opportunities");
}
