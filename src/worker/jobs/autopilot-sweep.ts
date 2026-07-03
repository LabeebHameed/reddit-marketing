import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db, tables } from "@/db";
import type { RuleSummary } from "@/lib/ai/rules-summary";
import { audit } from "@/lib/audit";
import { getSetting } from "@/lib/settings";
import { QUEUES, type JobDefinition } from "./types";

const MAX_DRAFTS_PER_SWEEP = 3;

/**
 * The autonomous loop: when autopilot is on, this sweep
 *  1. requests drafts for the best classified opportunities, and
 *  2. auto-approves the single best unapproved draft and queues it for posting.
 * Throttles are enforced downstream by post-content; the hard rule enforced
 * HERE is that subreddits with unknown/missing rule summaries never autopilot.
 */
export const autopilotSweepJob: JobDefinition = {
  name: QUEUES.autopilotSweep,
  cron: "*/5 * * * *",
  handler: async (jobs, boss) => {
    const autopilot = await getSetting("autopilot");
    if (!autopilot?.enabled) return;

    const products = await db.query.products.findMany({
      where: and(eq(tables.products.isActive, true), eq(tables.products.autopilotEnabled, true)),
    });
    if (products.length === 0) return;
    const productIds = products.map((p) => p.id);

    const knownRules = sql`${tables.subreddits.ruleSummary} is not null
      and ${tables.subreddits.ruleSummary}->>'selfPromoPolicy' != 'unknown'`;

    // 1. Draft the best classified opportunities that have no draft yet.
    const toDraft = await db
      .select({ id: tables.opportunities.id })
      .from(tables.opportunities)
      .innerJoin(tables.subreddits, eq(tables.opportunities.subredditId, tables.subreddits.id))
      .leftJoin(tables.drafts, eq(tables.drafts.opportunityId, tables.opportunities.id))
      .where(
        and(
          eq(tables.opportunities.status, "classified"),
          inArray(tables.opportunities.productId, productIds),
          eq(tables.subreddits.status, "active"),
          knownRules,
          isNull(tables.drafts.id),
        ),
      )
      .orderBy(desc(tables.opportunities.relevanceScore))
      .limit(MAX_DRAFTS_PER_SWEEP);

    for (const opp of toDraft) {
      await boss.send(QUEUES.draftContent, { opportunityId: opp.id }, { singletonKey: opp.id });
    }

    // 2. Auto-approve the single best pending draft and queue it.
    const [best] = await db
      .select({
        draftId: tables.drafts.id,
        opportunityId: tables.opportunities.id,
        subName: tables.subreddits.name,
        ruleSummary: tables.subreddits.ruleSummary,
        confidence: tables.drafts.confidence,
      })
      .from(tables.drafts)
      .innerJoin(tables.opportunities, eq(tables.drafts.opportunityId, tables.opportunities.id))
      .innerJoin(tables.subreddits, eq(tables.opportunities.subredditId, tables.subreddits.id))
      .where(
        and(
          isNull(tables.drafts.approvedAt),
          eq(tables.drafts.shouldSkip, false),
          isNotNull(tables.drafts.confidence),
          sql`${tables.drafts.confidence} >= 0.6`,
          eq(tables.opportunities.status, "drafted"),
          inArray(tables.opportunities.productId, productIds),
          eq(tables.subreddits.status, "active"),
          knownRules,
        ),
      )
      .orderBy(
        desc(sql`coalesce(${tables.opportunities.relevanceScore}, 0) * ${tables.drafts.confidence}`),
      )
      .limit(1);

    if (!best) return;

    // Defense in depth: re-check the rule summary before auto-posting.
    const summary = best.ruleSummary as RuleSummary | null;
    if (!summary || summary.selfPromoPolicy === "unknown") return;

    await db
      .update(tables.drafts)
      .set({ approvedAt: new Date(), approvedByAutopilot: true, updatedAt: new Date() })
      .where(eq(tables.drafts.id, best.draftId));
    await db
      .update(tables.opportunities)
      .set({ status: "queued", updatedAt: new Date() })
      .where(eq(tables.opportunities.id, best.opportunityId));
    await boss.send(
      QUEUES.postContent,
      { opportunityId: best.opportunityId },
      { singletonKey: best.opportunityId },
    );

    await audit("autopilot.approved", {
      entityType: "opportunity",
      entityId: best.opportunityId,
      detail: { subreddit: best.subName, confidence: best.confidence },
    });
  },
};
