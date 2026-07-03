"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Check, ExternalLink, RefreshCw, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { approveDraft, regenerateDraft, rejectDraft } from "@/actions/drafts";
import { SelfPromoBadge, type RuleSummary } from "@/components/rule-badge";

export type QueueItem = {
  draftId: string;
  content: string;
  confidence: number | null;
  disclosureIncluded: boolean;
  includesLink: boolean;
  version: number;
  modelUsed: string | null;
  threadTitle: string;
  threadBody: string;
  permalink: string;
  author: string;
  subName: string;
  productName: string;
  relevanceScore: number | null;
  relevanceReason: string | null;
  ruleSummary: RuleSummary | null;
  dryRun: boolean;
  isFollowup?: boolean;
};

export function DraftEditor({ item }: { item: QueueItem }) {
  const [content, setContent] = useState(item.content);
  const [pending, startTransition] = useTransition();
  const edited = content.trim() !== item.content.trim();
  const policy = item.ruleSummary?.selfPromoPolicy ?? "unknown";

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {item.isFollowup && (
            <Badge className="bg-violet-600 text-white hover:bg-violet-600">follow-up</Badge>
          )}
          <span className="font-medium text-foreground">r/{item.subName}</span>
          <span>u/{item.author}</span>
          <Badge variant="outline" className="font-normal">{item.productName}</Badge>
          <SelfPromoBadge summary={item.ruleSummary} />
          {item.relevanceScore !== null && (
            <Badge variant="outline" className="font-normal">
              relevance {Math.round(item.relevanceScore * 100)}
            </Badge>
          )}
          {item.confidence !== null && (
            <Badge
              variant="outline"
              className={`font-normal ${item.confidence >= 0.8 ? "border-emerald-800 text-emerald-300" : "border-amber-800 text-amber-300"}`}
            >
              confidence {Math.round(item.confidence * 100)}
            </Badge>
          )}
          {item.version > 1 && <Badge variant="outline" className="font-normal">v{item.version}</Badge>}
        </div>
        <a
          href={item.permalink}
          target="_blank"
          rel="noreferrer"
          className="font-medium hover:underline"
        >
          {item.threadTitle} <ExternalLink className="ml-1 inline h-3 w-3" />
        </a>
        {item.threadBody && (
          <p className="line-clamp-2 text-sm text-muted-foreground">{item.threadBody}</p>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {policy === "unknown" && (
          <p className="rounded-md border border-amber-800 bg-amber-950/40 px-3 py-2 text-xs text-amber-300">
            This subreddit&apos;s self-promo policy is unknown — autopilot never posts here; review
            extra carefully.
          </p>
        )}
        {item.ruleSummary?.redFlags && item.ruleSummary.redFlags.length > 0 && (
          <p className="text-xs text-muted-foreground">
            <span className="font-medium">Gets removed here:</span>{" "}
            {item.ruleSummary.redFlags.join("; ")}
          </p>
        )}
        <Textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          rows={6}
          className="font-mono text-sm"
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            disabled={pending || content.trim().length < 20}
            onClick={() =>
              startTransition(async () => {
                await approveDraft(item.draftId, edited ? content : undefined);
                toast.success(
                  item.dryRun
                    ? "Approved (dry run — nothing will hit Reddit)"
                    : "Approved — posting when throttles allow",
                );
              })
            }
          >
            <Check className="mr-1 h-3.5 w-3.5" />
            {item.dryRun ? "Approve (dry run)" : "Approve & post"}
          </Button>
          {!item.isFollowup && (
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  await regenerateDraft(item.draftId);
                  toast.success("Regeneration queued");
                })
              }
            >
              <RefreshCw className="mr-1 h-3.5 w-3.5" /> Regenerate
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                await rejectDraft(item.draftId);
                toast.success("Rejected");
              })
            }
          >
            <X className="mr-1 h-3.5 w-3.5" /> Reject
          </Button>
          {item.modelUsed && (
            <span className="ml-auto text-xs text-muted-foreground">{item.modelUsed}</span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
