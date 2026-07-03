import { desc, eq, isNull } from "drizzle-orm";
import { db, tables } from "@/db";
import { isDryRun } from "@/lib/settings";
import { Card, CardContent } from "@/components/ui/card";
import { DraftEditor } from "@/components/draft-editor";
import type { RuleSummary } from "@/components/rule-badge";

export const dynamic = "force-dynamic";

export default async function QueuePage() {
  const dryRun = await isDryRun();

  const rows = await db
    .select({
      draftId: tables.drafts.id,
      content: tables.drafts.content,
      contentEdited: tables.drafts.contentEdited,
      confidence: tables.drafts.confidence,
      disclosureIncluded: tables.drafts.disclosureIncluded,
      includesLink: tables.drafts.includesLink,
      version: tables.drafts.version,
      modelUsed: tables.drafts.modelUsed,
      threadTitle: tables.opportunities.title,
      threadBody: tables.opportunities.body,
      permalink: tables.opportunities.permalink,
      author: tables.opportunities.author,
      relevanceScore: tables.opportunities.relevanceScore,
      relevanceReason: tables.opportunities.relevanceReason,
      subName: tables.subreddits.name,
      ruleSummary: tables.subreddits.ruleSummary,
      productName: tables.products.name,
    })
    .from(tables.drafts)
    .innerJoin(tables.opportunities, eq(tables.drafts.opportunityId, tables.opportunities.id))
    .innerJoin(tables.subreddits, eq(tables.opportunities.subredditId, tables.subreddits.id))
    .innerJoin(tables.products, eq(tables.opportunities.productId, tables.products.id))
    .where(isNull(tables.drafts.approvedAt))
    .orderBy(desc(tables.drafts.createdAt))
    .limit(50);

  const pending = rows;

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Approval Queue</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          AI-drafted replies waiting for your sign-off. Edit freely — your version is what gets
          posted. {dryRun && "Dry run is ON: approvals never reach Reddit."}
        </p>
      </div>

      {pending.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Queue is empty. Drafts appear here after you click &quot;Draft reply&quot; on an
            opportunity (or automatically in autopilot mode).
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {pending.map((r) => (
            <DraftEditor
              key={r.draftId}
              item={{
                ...r,
                content: r.contentEdited ?? r.content,
                threadBody: r.threadBody ?? "",
                ruleSummary: r.ruleSummary as RuleSummary | null,
                dryRun,
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
