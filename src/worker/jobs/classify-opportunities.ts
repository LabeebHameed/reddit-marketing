import { asc, eq, sql } from "drizzle-orm";
import { db, tables } from "@/db";
import { classifyOpportunities } from "@/lib/ai/classify";
import { audit } from "@/lib/audit";
import { getSetting } from "@/lib/settings";
import { QUEUES, type JobDefinition } from "./types";

const BATCH_PER_CALL = 10;
const MAX_PER_SWEEP = 30;
const MIN_RELEVANCE = 0.7;

/**
 * Cron sweep: batches `discovered` opportunities into AI classification calls
 * (up to 10 per call, grouped by product so product context is sent once).
 */
export const classifyOpportunitiesJob: JobDefinition = {
  name: QUEUES.classifyOpportunities,
  cron: "*/5 * * * *",
  handler: async () => {
    const ai = await getSetting("ai_provider");
    if (!ai?.model) return; // AI not configured yet — leave rows for later.

    const pending = await db
      .select({
        id: tables.opportunities.id,
        productId: tables.opportunities.productId,
        title: tables.opportunities.title,
        body: tables.opportunities.body,
        subName: tables.subreddits.name,
      })
      .from(tables.opportunities)
      .innerJoin(tables.subreddits, eq(tables.opportunities.subredditId, tables.subreddits.id))
      .where(eq(tables.opportunities.status, "discovered"))
      .orderBy(asc(tables.opportunities.createdAt))
      .limit(MAX_PER_SWEEP);

    if (pending.length === 0) return;

    const byProduct = new Map<string, typeof pending>();
    for (const row of pending) {
      const list = byProduct.get(row.productId) ?? [];
      list.push(row);
      byProduct.set(row.productId, list);
    }

    for (const [productId, rows] of byProduct) {
      const product = await db.query.products.findFirst({
        where: eq(tables.products.id, productId),
      });
      if (!product) continue;

      for (let i = 0; i < rows.length; i += BATCH_PER_CALL) {
        const batch = rows.slice(i, i + BATCH_PER_CALL);
        let results;
        try {
          results = await classifyOpportunities(
            product,
            batch.map((b) => ({ title: b.title, body: b.body ?? "", subreddit: b.subName })),
          );
        } catch (err) {
          console.error(`[classify] batch failed for product ${product.name}`, err);
          continue; // rows stay `discovered`; retried next sweep
        }

        const accepted: string[] = [];
        for (let j = 0; j < batch.length; j++) {
          const r = results[j];
          const passes = r.relevance >= MIN_RELEVANCE && r.intent === "seeking_solution";
          await db
            .update(tables.opportunities)
            .set({
              relevanceScore: r.relevance,
              relevanceReason: r.reason,
              status: passes ? "classified" : "skipped",
              skipReason: passes ? null : `classifier: ${r.intent} (${r.relevance.toFixed(2)})`,
              updatedAt: new Date(),
            })
            .where(eq(tables.opportunities.id, batch[j].id));
          if (passes) accepted.push(batch[j].id);
        }

        if (accepted.length > 0) {
          await audit("opportunities.classified", {
            entityType: "product",
            entityId: productId,
            detail: { accepted: accepted.length, total: batch.length },
          });
        }
      }
    }

    // Expire stale opportunities that never made it to posting (>7 days old).
    await db.execute(sql`
      update opportunities set status = 'expired', updated_at = now()
      where status in ('discovered','classified','drafted')
      and reddit_created_at < now() - interval '7 days'
    `);
  },
};
