import { eq, sql } from "drizzle-orm";
import { db, tables } from "@/db";
import { applyGuardrails, draftReply } from "@/lib/ai/draft";
import type { RuleSummary } from "@/lib/ai/rules-summary";
import { audit } from "@/lib/audit";
import { QUEUES, type JobDefinition } from "./types";

export type DraftContentPayload = { opportunityId: string; regenerate?: boolean };

const MAX_GENERATION_ATTEMPTS = 2;

export const draftContentJob: JobDefinition<DraftContentPayload> = {
  name: QUEUES.draftContent,
  handler: async (jobs) => {
    for (const job of jobs) {
      const { opportunityId, regenerate } = job.data;

      const opp = await db.query.opportunities.findFirst({
        where: eq(tables.opportunities.id, opportunityId),
      });
      if (!opp || !["classified", "drafted"].includes(opp.status)) continue;

      const existing = await db.query.drafts.findFirst({
        where: eq(tables.drafts.opportunityId, opportunityId),
      });
      if (existing && !regenerate) continue;

      const [product, sub] = await Promise.all([
        db.query.products.findFirst({ where: eq(tables.products.id, opp.productId) }),
        db.query.subreddits.findFirst({ where: eq(tables.subreddits.id, opp.subredditId) }),
      ]);
      if (!product || !sub) continue;

      const ruleSummary = (sub.ruleSummary as RuleSummary | null) ?? null;

      let lastReason = "unknown";
      let stored = false;
      for (let attempt = 0; attempt < MAX_GENERATION_ATTEMPTS && !stored; attempt++) {
        const draft = await draftReply({
          product,
          thread: {
            title: opp.title,
            body: opp.body ?? "",
            subreddit: sub.name,
            author: opp.author,
          },
          ruleSummary,
        });

        const verdict = applyGuardrails(draft, ruleSummary);
        if (!verdict.ok) {
          lastReason = verdict.reason ?? "guardrail rejection";
          // The model's own skip decision is final — regenerating won't change the thread.
          if (draft.should_skip) break;
          continue;
        }

        const values = {
          opportunityId,
          content: verdict.content!,
          confidence: draft.confidence,
          shouldSkip: false,
          disclosureIncluded: draft.discloses_affiliation,
          includesLink: /https?:\/\//i.test(verdict.content!),
          modelUsed: draft.modelUsed,
          promptTokens: draft.promptTokens,
          completionTokens: draft.completionTokens,
        };

        if (existing) {
          await db
            .update(tables.drafts)
            .set({
              ...values,
              contentEdited: null,
              version: sql`${tables.drafts.version} + 1`,
              approvedAt: null,
              updatedAt: new Date(),
            })
            .where(eq(tables.drafts.id, existing.id));
        } else {
          await db.insert(tables.drafts).values(values);
        }

        await db
          .update(tables.opportunities)
          .set({ status: "drafted", updatedAt: new Date() })
          .where(eq(tables.opportunities.id, opportunityId));

        await audit("draft.created", {
          entityType: "opportunity",
          entityId: opportunityId,
          detail: { confidence: draft.confidence, attempt: attempt + 1 },
        });
        stored = true;
      }

      if (!stored) {
        await db
          .update(tables.opportunities)
          .set({ status: "skipped", skipReason: `draft: ${lastReason}`, updatedAt: new Date() })
          .where(eq(tables.opportunities.id, opportunityId));
        await audit("draft.skipped", {
          entityType: "opportunity",
          entityId: opportunityId,
          detail: { reason: lastReason },
        });
      }
    }
  },
};
