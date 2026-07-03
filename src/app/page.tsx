import Link from "next/link";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { db, tables } from "@/db";
import { getSetting, getThrottles } from "@/lib/settings";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

function StatTile({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <Card>
      <CardContent className="pt-5">
        <div className="text-3xl font-semibold tabular-nums">{value}</div>
        <div className="mt-1 text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
        {sub && <div className="mt-1 text-xs text-muted-foreground">{sub}</div>}
      </CardContent>
    </Card>
  );
}

export default async function DashboardPage() {
  const since7d = new Date(Date.now() - 7 * 24 * 3600_000);
  const since24h = new Date(Date.now() - 24 * 3600_000);

  const [
    [{ opps7d }],
    [{ pendingApprovals }],
    [{ postsToday }],
    [{ karma }],
    throttles,
    heartbeat,
    paused,
    autopilot,
    dryRun,
    backedOffSubs,
    recentEvents,
    aiConfigured,
    redditConfigured,
  ] = await Promise.all([
    db
      .select({ opps7d: sql<number>`count(*)::int` })
      .from(tables.opportunities)
      .where(gt(tables.opportunities.createdAt, since7d)),
    db
      .select({ pendingApprovals: sql<number>`count(*)::int` })
      .from(tables.drafts)
      .where(isNull(tables.drafts.approvedAt)),
    db
      .select({ postsToday: sql<number>`count(*)::int` })
      .from(tables.postedContent)
      .where(
        and(gt(tables.postedContent.postedAt, since24h), eq(tables.postedContent.isDryRun, false)),
      ),
    db
      .select({ karma: sql<number>`coalesce(sum(${tables.postedContent.score}), 0)::int` })
      .from(tables.postedContent)
      .where(eq(tables.postedContent.isDryRun, false)),
    getThrottles(),
    getSetting("worker_heartbeat"),
    getSetting("posting_paused"),
    getSetting("autopilot"),
    getSetting("dry_run"),
    db.query.subreddits.findMany({ where: eq(tables.subreddits.status, "backed_off") }),
    db.query.auditLog.findMany({ orderBy: [desc(tables.auditLog.createdAt)], limit: 12 }),
    getSetting("ai_provider").then((s) => Boolean(s?.model)),
    getSetting("reddit_credentials").then((s) => Boolean(s?.clientId)),
  ]);

  const workerAlive =
    heartbeat && Date.now() - new Date(heartbeat.at).getTime() < 180_000;
  const dryRunOn = process.env.DRY_RUN === "true" || (dryRun?.enabled ?? true);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        <div className="flex gap-2 text-xs">
          <span className={`rounded-full px-3 py-1 ${autopilot?.enabled ? "bg-emerald-950 text-emerald-300" : "bg-muted text-muted-foreground"}`}>
            autopilot {autopilot?.enabled ? "on" : "off"}
          </span>
          <span className={`rounded-full px-3 py-1 ${dryRunOn ? "bg-amber-950 text-amber-300" : "bg-muted text-muted-foreground"}`}>
            dry run {dryRunOn ? "on" : "off"}
          </span>
        </div>
      </div>

      {(!redditConfigured || !aiConfigured) && (
        <Alert>
          <AlertTitle>Finish setup</AlertTitle>
          <AlertDescription>
            {!redditConfigured && <span>Reddit credentials are not configured. </span>}
            {!aiConfigured && <span>AI provider is not configured. </span>}
            <Link href="/settings" className="underline">
              Go to Settings →
            </Link>
          </AlertDescription>
        </Alert>
      )}

      {!workerAlive && (
        <Alert variant="destructive">
          <AlertTitle>Worker is not running</AlertTitle>
          <AlertDescription>
            No heartbeat in the last 3 minutes — discovery, drafting, posting and tracking are all
            stopped. Start it with <code>npm run worker</code> (or check the worker container).
          </AlertDescription>
        </Alert>
      )}

      {paused?.paused && (
        <Alert variant="destructive">
          <AlertTitle>Posting paused</AlertTitle>
          <AlertDescription>
            {paused.reason} — fix credentials in{" "}
            <Link href="/settings" className="underline">
              Settings
            </Link>
            .
          </AlertDescription>
        </Alert>
      )}

      {backedOffSubs.length > 0 && (
        <Alert>
          <AlertTitle>Backed off from {backedOffSubs.length} subreddit(s)</AlertTitle>
          <AlertDescription>
            {backedOffSubs.map((s) => `r/${s.name}`).join(", ")} removed our comments repeatedly.
            Posting there resumes automatically after the cooldown, or clear it on the{" "}
            <Link href="/subreddits" className="underline">
              Subreddits page
            </Link>
            .
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Opportunities (7d)" value={opps7d} />
        <StatTile label="Awaiting approval" value={pendingApprovals} />
        <StatTile
          label="Posts today"
          value={`${postsToday}/${throttles.maxPostsPerDay}`}
          sub="real posts, trailing 24h"
        />
        <StatTile label="Karma earned" value={karma} sub="sum of live scores" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent activity</CardTitle>
        </CardHeader>
        <CardContent>
          {recentEvents.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No activity yet — add a product to kick off discovery.
            </p>
          ) : (
            <ul className="space-y-2 text-sm">
              {recentEvents.map((e) => (
                <li key={e.id} className="flex items-baseline gap-3">
                  <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                    {e.createdAt.toLocaleTimeString()}
                  </span>
                  <span className="font-medium">{e.event}</span>
                  {e.detail != null && (
                    <span className="truncate text-xs text-muted-foreground">
                      {JSON.stringify(e.detail).slice(0, 100)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
