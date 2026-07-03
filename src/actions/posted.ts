"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, tables } from "@/db";
import { audit } from "@/lib/audit";
import { redditClientFromSettings } from "@/lib/reddit/client";

/** Deletes one of our posts/comments from Reddit and marks it locally. */
export async function deletePostedContent(id: string) {
  const row = await db.query.postedContent.findFirst({
    where: eq(tables.postedContent.id, id),
  });
  if (!row) return;

  if (!row.isDryRun && !row.redditFullname.startsWith("dryrun_")) {
    const client = await redditClientFromSettings();
    await client.delete(row.redditFullname);
  }

  await db
    .update(tables.postedContent)
    .set({ isDeletedByUs: true, trackingTier: 2, updatedAt: new Date() })
    .where(eq(tables.postedContent.id, id));

  await audit("post.deleted_by_us", { entityType: "posted_content", entityId: id });
  revalidatePath("/posted");
}
