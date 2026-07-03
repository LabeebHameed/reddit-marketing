import { notFound } from "next/navigation";
import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { db, tables } from "@/db";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { KeywordManager, ProductEditForm } from "@/components/product-forms";
import { ProductSubredditTable } from "@/components/product-subreddit-table";
import type { RuleSummary } from "@/components/rule-badge";

export const dynamic = "force-dynamic";

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const product = await db.query.products.findFirst({ where: eq(tables.products.id, id) });
  if (!product) notFound();

  const [keywordRows, subRows] = await Promise.all([
    db.query.keywords.findMany({
      where: eq(tables.keywords.productId, id),
      orderBy: [asc(tables.keywords.kind), asc(tables.keywords.phrase)],
    }),
    db
      .select({
        subredditId: tables.subreddits.id,
        name: tables.subreddits.name,
        subscribers: tables.subreddits.subscribers,
        status: tables.subreddits.status,
        ruleSummary: tables.subreddits.ruleSummary,
        isMonitored: tables.productSubreddits.isMonitored,
        relevanceScore: tables.productSubreddits.relevanceScore,
        source: tables.productSubreddits.source,
      })
      .from(tables.productSubreddits)
      .innerJoin(tables.subreddits, eq(tables.productSubreddits.subredditId, tables.subreddits.id))
      .where(eq(tables.productSubreddits.productId, id))
      .orderBy(asc(tables.subreddits.name)),
  ]);

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <Link href="/products" className="text-xs text-muted-foreground hover:underline">
          ← Products
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{product.name}</h1>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
        </CardHeader>
        <CardContent>
          <ProductEditForm
            productId={product.id}
            initial={{
              name: product.name,
              description: product.description,
              url: product.url ?? undefined,
              targetAudience: product.targetAudience ?? undefined,
            }}
            isActive={product.isActive}
            autopilotEnabled={product.autopilotEnabled}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Keywords</CardTitle>
          <CardDescription>
            Match phrases are checked against every new post in monitored subreddits (free).
            Search queries run against Reddit search hourly. Negatives disqualify posts.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <KeywordManager
            productId={product.id}
            keywords={keywordRows.map((k) => ({
              id: k.id,
              phrase: k.phrase,
              kind: k.kind,
              source: k.source,
              isActive: k.isActive,
            }))}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Subreddits</CardTitle>
          <CardDescription>
            Monitored subreddits are polled for new posts every few minutes. The promo badge shows
            each community&apos;s self-promotion policy (AI-summarized from its rules).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ProductSubredditTable
            productId={product.id}
            rows={subRows.map((r) => ({
              ...r,
              ruleSummary: r.ruleSummary as RuleSummary | null,
            }))}
          />
        </CardContent>
      </Card>
    </div>
  );
}
