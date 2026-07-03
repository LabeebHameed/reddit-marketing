import { desc, eq, sql } from "drizzle-orm";
import { db, tables } from "@/db";
import { Card, CardContent } from "@/components/ui/card";
import { SubredditPerformanceTable } from "@/components/subreddit-performance";
import type { RuleSummary } from "@/components/rule-badge";

export const dynamic = "force-dynamic";

export default async function SubredditsPage() {
  const rows = await db
    .select({
      id: tables.subreddits.id,
      name: tables.subreddits.name,
      subscribers: tables.subreddits.subscribers,
      status: tables.subreddits.status,
      backedOffUntil: tables.subreddits.backedOffUntil,
      ruleSummary: tables.subreddits.ruleSummary,
      rulesFetchedAt: tables.subreddits.rulesFetchedAt,
      postCount: sql<number>`(select count(*) from ${tables.postedContent} where ${tables.postedContent.subredditId} = ${tables.subreddits.id} and ${tables.postedContent.isDryRun} = false)::int`,
      avgScore: sql<number>`coalesce((select avg(${tables.postedContent.score}) from ${tables.postedContent} where ${tables.postedContent.subredditId} = ${tables.subreddits.id} and ${tables.postedContent.isDryRun} = false), 0)::float`,
      removals: sql<number>`(select count(*) from ${tables.postedContent} where ${tables.postedContent.subredditId} = ${tables.subreddits.id} and ${tables.postedContent.isRemoved} = true)::int`,
      oppCount: sql<number>`(select count(*) from ${tables.opportunities} where ${tables.opportunities.subredditId} = ${tables.subreddits.id})::int`,
    })
    .from(tables.subreddits)
    .orderBy(desc(sql`(select count(*) from ${tables.opportunities} where ${tables.opportunities.subredditId} = ${tables.subreddits.id})`));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Subreddits</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Every community the tool knows about, with posting performance and rule intel. Subs that
          remove our comments twice in 30 days get backed off automatically.
        </p>
      </div>

      {rows.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No subreddits yet — they appear when discovery runs or you add one on a product page.
          </CardContent>
        </Card>
      ) : (
        <SubredditPerformanceTable
          rows={rows.map((r) => ({
            ...r,
            ruleSummary: r.ruleSummary as RuleSummary | null,
            backedOffUntil: r.backedOffUntil?.toISOString() ?? null,
            rulesFetchedAt: r.rulesFetchedAt?.toISOString() ?? null,
          }))}
        />
      )}
    </div>
  );
}
