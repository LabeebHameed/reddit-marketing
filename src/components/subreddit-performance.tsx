"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SelfPromoBadge, SubStatusBadge, type RuleSummary } from "@/components/rule-badge";
import { clearBackoff, refreshRules } from "@/actions/subreddits";

type Row = {
  id: string;
  name: string;
  subscribers: number | null;
  status: "active" | "backed_off" | "banned" | "blocked";
  backedOffUntil: string | null;
  ruleSummary: RuleSummary | null;
  rulesFetchedAt: string | null;
  postCount: number;
  avgScore: number;
  removals: number;
  oppCount: number;
};

export function SubredditPerformanceTable({ rows }: { rows: Row[] }) {
  const [pending, startTransition] = useTransition();
  const [expanded, setExpanded] = useState<string | null>(null);

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead />
          <TableHead>Subreddit</TableHead>
          <TableHead className="text-right">Members</TableHead>
          <TableHead className="text-right">Opportunities</TableHead>
          <TableHead className="text-right">Posts</TableHead>
          <TableHead className="text-right">Avg score</TableHead>
          <TableHead className="text-right">Removals</TableHead>
          <TableHead>Self-promo</TableHead>
          <TableHead>Status</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <>
            <TableRow key={r.id}>
              <TableCell>
                <button
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() => setExpanded(expanded === r.id ? null : r.id)}
                  title="Show rule summary"
                >
                  {expanded === r.id ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronRight className="h-4 w-4" />
                  )}
                </button>
              </TableCell>
              <TableCell>
                <a
                  href={`https://reddit.com/r/${r.name}`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium hover:underline"
                >
                  r/{r.name}
                </a>
              </TableCell>
              <TableCell className="text-right tabular-nums text-muted-foreground">
                {r.subscribers
                  ? Intl.NumberFormat("en", { notation: "compact" }).format(r.subscribers)
                  : "—"}
              </TableCell>
              <TableCell className="text-right tabular-nums">{r.oppCount}</TableCell>
              <TableCell className="text-right tabular-nums">{r.postCount}</TableCell>
              <TableCell className="text-right tabular-nums">
                {r.postCount > 0 ? r.avgScore.toFixed(1) : "—"}
              </TableCell>
              <TableCell
                className={`text-right tabular-nums ${r.removals > 0 ? "text-red-400" : ""}`}
              >
                {r.removals}
              </TableCell>
              <TableCell>
                <SelfPromoBadge summary={r.ruleSummary} />
              </TableCell>
              <TableCell>
                <div className="flex flex-col gap-1">
                  <SubStatusBadge status={r.status} />
                  {r.status === "backed_off" && r.backedOffUntil && (
                    <span className="text-[10px] text-muted-foreground">
                      until {new Date(r.backedOffUntil).toLocaleDateString()}
                    </span>
                  )}
                </div>
              </TableCell>
              <TableCell>
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    title="Re-fetch rules"
                    disabled={pending}
                    onClick={() =>
                      startTransition(async () => {
                        await refreshRules(r.id);
                        toast.success(`Rules refresh queued for r/${r.name}`);
                      })
                    }
                  >
                    <RefreshCw className="h-4 w-4" />
                  </Button>
                  {r.status === "backed_off" && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={pending}
                      onClick={() =>
                        startTransition(async () => {
                          await clearBackoff(r.id);
                          toast.success(`r/${r.name} reactivated`);
                        })
                      }
                    >
                      Clear
                    </Button>
                  )}
                </div>
              </TableCell>
            </TableRow>
            {expanded === r.id && (
              <TableRow key={`${r.id}-detail`}>
                <TableCell colSpan={10} className="bg-muted/30">
                  {r.ruleSummary ? (
                    <div className="space-y-1.5 p-2 text-sm">
                      <p>
                        <span className="font-medium">Link policy:</span>{" "}
                        {r.ruleSummary.linkPolicy || "—"}
                      </p>
                      <p>
                        <span className="font-medium">Tone:</span> {r.ruleSummary.toneNotes || "—"}
                      </p>
                      <p>
                        <span className="font-medium">Disclosure required:</span>{" "}
                        {r.ruleSummary.disclosureRequired ? "yes" : "no"}
                      </p>
                      {r.ruleSummary.redFlags?.length > 0 && (
                        <p>
                          <span className="font-medium">Gets removed here:</span>{" "}
                          {r.ruleSummary.redFlags.join("; ")}
                        </p>
                      )}
                      {r.rulesFetchedAt && (
                        <p className="text-xs text-muted-foreground">
                          rules fetched {new Date(r.rulesFetchedAt).toLocaleDateString()}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="p-2 text-sm text-muted-foreground">
                      No rule summary yet — click refresh to fetch and summarize this
                      subreddit&apos;s rules.
                    </p>
                  )}
                </TableCell>
              </TableRow>
            )}
          </>
        ))}
      </TableBody>
    </Table>
  );
}
