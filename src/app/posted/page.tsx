import { desc, eq } from "drizzle-orm";
import { db, tables } from "@/db";
import { Card, CardContent } from "@/components/ui/card";
import { PostedTable } from "@/components/posted-table";

export const dynamic = "force-dynamic";

export default async function PostedPage() {
  const rows = await db
    .select({
      id: tables.postedContent.id,
      kind: tables.postedContent.kind,
      content: tables.postedContent.content,
      permalink: tables.postedContent.permalink,
      postedAt: tables.postedContent.postedAt,
      score: tables.postedContent.score,
      replyCount: tables.postedContent.replyCount,
      isRemoved: tables.postedContent.isRemoved,
      isDeletedByUs: tables.postedContent.isDeletedByUs,
      isDryRun: tables.postedContent.isDryRun,
      trackingTier: tables.postedContent.trackingTier,
      subName: tables.subreddits.name,
      productName: tables.products.name,
    })
    .from(tables.postedContent)
    .innerJoin(tables.subreddits, eq(tables.postedContent.subredditId, tables.subreddits.id))
    .innerJoin(tables.products, eq(tables.postedContent.productId, tables.products.id))
    .orderBy(desc(tables.postedContent.postedAt))
    .limit(200);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Posted</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Everything the tool has posted from your account, with live scores and reply counts.
          Fresh posts are tracked every 15 minutes for the first day, then less often.
        </p>
      </div>

      {rows.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Nothing posted yet.
          </CardContent>
        </Card>
      ) : (
        <PostedTable
          rows={rows.map((r) => ({ ...r, postedAt: r.postedAt.toISOString() }))}
        />
      )}
    </div>
  );
}
