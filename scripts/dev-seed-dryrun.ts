/** Seeds a queued opportunity + approved draft, then enqueues post-content. */
import "dotenv/config";
import { db, tables } from "@/db";
import { enqueue } from "@/lib/queue";
import { QUEUES } from "@/worker/jobs/types";

async function main() {
  const [product] = await db
    .insert(tables.products)
    .values({ name: "E2E Test Product", description: "a test product for dry-run e2e" })
    .returning();

  const [sub] = await db
    .insert(tables.subreddits)
    .values({ name: "test", title: "r/test", subscribers: 10000 })
    .onConflictDoUpdate({ target: tables.subreddits.name, set: { updatedAt: new Date() } })
    .returning();

  const [opp] = await db
    .insert(tables.opportunities)
    .values({
      productId: product.id,
      subredditId: sub.id,
      redditFullname: "t3_e2etest1",
      kind: "post",
      permalink: "https://reddit.com/r/test/comments/e2etest1",
      title: "Looking for a tool to test things end to end?",
      body: "I need something that tests my whole pipeline, any recommendations?",
      author: "some_redditor",
      redditCreatedAt: new Date(),
      matchedKeywords: ["test"],
      prefilterScore: 2,
      relevanceScore: 0.9,
      relevanceReason: "explicitly asking for this category of tool",
      status: "queued",
      discoveredVia: "poll_new",
    })
    .returning();

  await db.insert(tables.drafts).values({
    opportunityId: opp.id,
    content:
      "e2e test draft content — long enough to pass the guardrail length check, with real advice.",
    confidence: 0.9,
    approvedAt: new Date(),
  });

  await enqueue(QUEUES.postContent, { opportunityId: opp.id }, { singletonKey: opp.id });
  console.log("seeded opportunity", opp.id);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
