"use server";

import { eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, tables } from "@/db";
import { audit } from "@/lib/audit";
import { enqueue } from "@/lib/queue";
import { QUEUES } from "@/worker/jobs/types";

export async function skipOpportunity(id: string, reason = "skipped by user") {
  await db
    .update(tables.opportunities)
    .set({ status: "skipped", skipReason: reason, updatedAt: new Date() })
    .where(eq(tables.opportunities.id, id));
  await audit("opportunity.skipped", { entityType: "opportunity", entityId: id });
  revalidatePath("/opportunities");
}

export async function bulkSkip(ids: string[]) {
  if (ids.length === 0) return;
  await db
    .update(tables.opportunities)
    .set({ status: "skipped", skipReason: "bulk skipped by user", updatedAt: new Date() })
    .where(inArray(tables.opportunities.id, ids));
  revalidatePath("/opportunities");
}

/** Queues AI drafting for a classified opportunity. */
export async function requestDraft(id: string) {
  await enqueue(QUEUES.draftContent, { opportunityId: id }, { singletonKey: id });
  await audit("opportunity.draft_requested", { entityType: "opportunity", entityId: id });
  revalidatePath("/opportunities");
}
