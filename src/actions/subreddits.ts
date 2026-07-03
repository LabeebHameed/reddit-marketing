"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, tables } from "@/db";
import { audit } from "@/lib/audit";
import { enqueue } from "@/lib/queue";
import { QUEUES } from "@/worker/jobs/types";

export async function addSubredditManually(productId: string, rawName: string) {
  const name = rawName
    .trim()
    .toLowerCase()
    .replace(/^\/?r\//, "");
  if (!name) return;

  const [sub] = await db
    .insert(tables.subreddits)
    .values({ name })
    .onConflictDoUpdate({ target: tables.subreddits.name, set: { updatedAt: new Date() } })
    .returning();

  await db
    .insert(tables.productSubreddits)
    .values({ productId, subredditId: sub.id, source: "manual" })
    .onConflictDoNothing();

  await enqueue(QUEUES.fetchSubRules, { subredditId: sub.id });
  await audit("subreddit.added_manually", { entityType: "subreddit", entityId: sub.id });
  revalidatePath(`/products/${productId}`);
}

export async function toggleMonitoring(productId: string, subredditId: string, monitored: boolean) {
  await db
    .update(tables.productSubreddits)
    .set({ isMonitored: monitored, updatedAt: new Date() })
    .where(
      and(
        eq(tables.productSubreddits.productId, productId),
        eq(tables.productSubreddits.subredditId, subredditId),
      ),
    );
  revalidatePath(`/products/${productId}`);
}

export async function removeProductSubreddit(productId: string, subredditId: string) {
  await db
    .delete(tables.productSubreddits)
    .where(
      and(
        eq(tables.productSubreddits.productId, productId),
        eq(tables.productSubreddits.subredditId, subredditId),
      ),
    );
  revalidatePath(`/products/${productId}`);
}

export async function refreshRules(subredditId: string) {
  await enqueue(QUEUES.fetchSubRules, { subredditId });
  revalidatePath("/subreddits");
}

export async function clearBackoff(subredditId: string) {
  await db
    .update(tables.subreddits)
    .set({ status: "active", backedOffUntil: null, updatedAt: new Date() })
    .where(eq(tables.subreddits.id, subredditId));
  await audit("subreddit.backoff_cleared", { entityType: "subreddit", entityId: subredditId });
  revalidatePath("/subreddits");
}
