"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { ExternalLink, PenLine, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { requestDraft, skipOpportunity } from "@/actions/opportunities";

export type OpportunityRow = {
  id: string;
  title: string;
  body: string;
  permalink: string;
  author: string;
  subName: string;
  productName: string;
  status: string;
  matchedKeywords: string[];
  prefilterScore: number;
  relevanceScore: number | null;
  relevanceReason: string | null;
  redditCreatedAt: string;
  hasDraft: boolean;
};

function timeAgo(iso: string): string {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

const STATUS_STYLES: Record<string, string> = {
  discovered: "bg-muted text-muted-foreground",
  classified: "bg-sky-950 text-sky-300 border-sky-800",
  drafted: "bg-violet-950 text-violet-300 border-violet-800",
  queued: "bg-amber-950 text-amber-300 border-amber-800",
  posted: "bg-emerald-950 text-emerald-300 border-emerald-800",
  skipped: "bg-muted text-muted-foreground",
  failed: "bg-red-950 text-red-300 border-red-800",
  expired: "bg-muted text-muted-foreground",
};

export function OpportunityCard({ opp }: { opp: OpportunityRow }) {
  const [pending, startTransition] = useTransition();
  const canDraft = opp.status === "classified" && !opp.hasDraft;
  const canSkip = ["discovered", "classified", "drafted"].includes(opp.status);

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">r/{opp.subName}</span>
              <span>u/{opp.author}</span>
              <span>{timeAgo(opp.redditCreatedAt)}</span>
              <Badge variant="outline" className={`${STATUS_STYLES[opp.status]} font-normal`}>
                {opp.status}
              </Badge>
              <Badge variant="outline" className="font-normal">
                {opp.productName}
              </Badge>
            </div>
            <a
              href={opp.permalink}
              target="_blank"
              rel="noreferrer"
              className="mt-1 block truncate font-medium hover:underline"
            >
              {opp.title}
            </a>
          </div>
          {opp.relevanceScore !== null && (
            <div className="shrink-0 text-right">
              <div className="text-lg font-semibold tabular-nums">
                {Math.round(opp.relevanceScore * 100)}
              </div>
              <div className="text-[10px] uppercase text-muted-foreground">relevance</div>
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {opp.body && (
          <p className="line-clamp-3 text-sm text-muted-foreground">{opp.body}</p>
        )}
        {opp.relevanceReason && (
          <p className="text-xs italic text-muted-foreground">AI: {opp.relevanceReason}</p>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          {opp.matchedKeywords.slice(0, 6).map((k) => (
            <Badge
              key={k}
              variant="outline"
              className={`font-normal ${k.startsWith("-") ? "border-red-800 text-red-300" : ""}`}
            >
              {k}
            </Badge>
          ))}
          <span className="text-xs text-muted-foreground">
            prefilter {opp.prefilterScore.toFixed(1)}
          </span>
        </div>
        <div className="flex gap-2">
          {canDraft && (
            <Button
              size="sm"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  await requestDraft(opp.id);
                  toast.success("Draft queued — check the Approval Queue shortly");
                })
              }
            >
              <PenLine className="mr-1 h-3.5 w-3.5" /> Draft reply
            </Button>
          )}
          {canSkip && (
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => startTransition(() => skipOpportunity(opp.id))}
            >
              <X className="mr-1 h-3.5 w-3.5" /> Skip
            </Button>
          )}
          <Button size="sm" variant="ghost" asChild>
            <a href={opp.permalink} target="_blank" rel="noreferrer">
              <ExternalLink className="mr-1 h-3.5 w-3.5" /> Open
            </a>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
