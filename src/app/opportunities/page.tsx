import Link from "next/link";
import { and, desc, eq, exists, sql, type SQL } from "drizzle-orm";
import { db, tables } from "@/db";
import { Card, CardContent } from "@/components/ui/card";
import { OpportunityCard } from "@/components/opportunity-card";

export const dynamic = "force-dynamic";

const FILTERS = ["actionable", "all", "discovered", "classified", "drafted", "posted", "skipped"] as const;

export default async function OpportunitiesPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; product?: string }>;
}) {
  const { filter = "actionable", product } = await searchParams;

  const conditions: SQL[] = [];
  if (filter === "actionable") {
    conditions.push(sql`${tables.opportunities.status} in ('discovered','classified','drafted')`);
  } else if (filter !== "all") {
    conditions.push(eq(tables.opportunities.status, filter as "discovered"));
  }
  if (product) conditions.push(eq(tables.opportunities.productId, product));

  const rows = await db
    .select({
      id: tables.opportunities.id,
      title: tables.opportunities.title,
      body: tables.opportunities.body,
      permalink: tables.opportunities.permalink,
      author: tables.opportunities.author,
      status: tables.opportunities.status,
      matchedKeywords: tables.opportunities.matchedKeywords,
      prefilterScore: tables.opportunities.prefilterScore,
      relevanceScore: tables.opportunities.relevanceScore,
      relevanceReason: tables.opportunities.relevanceReason,
      redditCreatedAt: tables.opportunities.redditCreatedAt,
      subName: tables.subreddits.name,
      productName: tables.products.name,
      hasDraft: exists(
        db
          .select({ one: sql`1` })
          .from(tables.drafts)
          .where(eq(tables.drafts.opportunityId, tables.opportunities.id)),
      ),
    })
    .from(tables.opportunities)
    .innerJoin(tables.subreddits, eq(tables.opportunities.subredditId, tables.subreddits.id))
    .innerJoin(tables.products, eq(tables.opportunities.productId, tables.products.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(
      desc(sql`coalesce(${tables.opportunities.relevanceScore}, 0)`),
      desc(tables.opportunities.redditCreatedAt),
    )
    .limit(100);

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Opportunities</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Threads where someone sounds like they need one of your products. Discovered posts are
          awaiting AI classification; classified ones are ready to draft.
        </p>
      </div>

      <div className="flex flex-wrap gap-1">
        {FILTERS.map((f) => (
          <Link
            key={f}
            href={`/opportunities?filter=${f}`}
            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              filter === f
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:text-foreground"
            }`}
          >
            {f}
          </Link>
        ))}
      </div>

      {rows.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Nothing here yet. Discovery runs every 10 minutes against monitored subreddits — make
            sure a product exists, keywords are generated, and the worker is running.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {rows.map((r) => (
            <OpportunityCard
              key={r.id}
              opp={{
                ...r,
                body: r.body ?? "",
                hasDraft: Boolean(r.hasDraft),
                redditCreatedAt: r.redditCreatedAt.toISOString(),
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
