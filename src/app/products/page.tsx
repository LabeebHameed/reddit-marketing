import Link from "next/link";
import { desc, eq, sql } from "drizzle-orm";
import { db, tables } from "@/db";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ProductCreateDialog } from "@/components/product-forms";

export const dynamic = "force-dynamic";

export default async function ProductsPage() {
  const products = await db
    .select({
      id: tables.products.id,
      name: tables.products.name,
      description: tables.products.description,
      isActive: tables.products.isActive,
      autopilotEnabled: tables.products.autopilotEnabled,
      keywordCount: sql<number>`(select count(*) from ${tables.keywords} where ${tables.keywords.productId} = ${tables.products.id})`,
      subCount: sql<number>`(select count(*) from ${tables.productSubreddits} where ${tables.productSubreddits.productId} = ${tables.products.id})`,
      oppCount: sql<number>`(select count(*) from ${tables.opportunities} where ${tables.opportunities.productId} = ${tables.products.id})`,
    })
    .from(tables.products)
    .orderBy(desc(tables.products.createdAt));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Products</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Each product gets its own keywords, monitored subreddits, and opportunity feed.
          </p>
        </div>
        <ProductCreateDialog />
      </div>

      {products.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No products yet. Add the thing you&apos;re building — keywords and subreddit discovery
            start automatically.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {products.map((p) => (
            <Link key={p.id} href={`/products/${p.id}`}>
              <Card className="h-full transition-colors hover:border-primary/50">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    {p.name}
                    {!p.isActive && <Badge variant="secondary">archived</Badge>}
                    {p.autopilotEnabled && <Badge className="bg-emerald-600">autopilot</Badge>}
                  </CardTitle>
                  <CardDescription className="line-clamp-2">{p.description}</CardDescription>
                </CardHeader>
                <CardContent className="flex gap-4 text-xs text-muted-foreground">
                  <span>{p.keywordCount} keywords</span>
                  <span>{p.subCount} subreddits</span>
                  <span>{p.oppCount} opportunities</span>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
