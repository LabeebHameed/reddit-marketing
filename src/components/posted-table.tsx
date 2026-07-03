"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { ArrowUp, ExternalLink, MessageSquare, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { deletePostedContent } from "@/actions/posted";

type Row = {
  id: string;
  kind: string;
  content: string;
  permalink: string | null;
  postedAt: string;
  score: number;
  replyCount: number;
  isRemoved: boolean;
  isDeletedByUs: boolean;
  isDryRun: boolean;
  trackingTier: number;
  subName: string;
  productName: string;
};

export function PostedTable({ rows }: { rows: Row[] }) {
  const [pending, startTransition] = useTransition();

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Content</TableHead>
          <TableHead>Where</TableHead>
          <TableHead>Posted</TableHead>
          <TableHead className="text-right">
            <ArrowUp className="inline h-3.5 w-3.5" />
          </TableHead>
          <TableHead className="text-right">
            <MessageSquare className="inline h-3.5 w-3.5" />
          </TableHead>
          <TableHead>Status</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.id} className={r.isRemoved || r.isDeletedByUs ? "opacity-50" : ""}>
            <TableCell className="max-w-md">
              <p className="line-clamp-2 text-sm">{r.content}</p>
            </TableCell>
            <TableCell className="whitespace-nowrap text-sm">
              <div className="font-medium">r/{r.subName}</div>
              <div className="text-xs text-muted-foreground">{r.productName}</div>
            </TableCell>
            <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
              {new Date(r.postedAt).toLocaleString()}
            </TableCell>
            <TableCell className="text-right tabular-nums">{r.isDryRun ? "—" : r.score}</TableCell>
            <TableCell className="text-right tabular-nums">
              {r.isDryRun ? "—" : r.replyCount}
            </TableCell>
            <TableCell>
              <div className="flex flex-wrap gap-1">
                {r.kind === "followup" && (
                  <Badge variant="outline" className="font-normal">follow-up</Badge>
                )}
                {r.isDryRun && <Badge variant="secondary">dry run</Badge>}
                {r.isRemoved && (
                  <Badge variant="outline" className="border-red-800 bg-red-950 font-normal text-red-300">
                    removed by mods
                  </Badge>
                )}
                {r.isDeletedByUs && <Badge variant="secondary">deleted</Badge>}
                {!r.isDryRun && !r.isRemoved && !r.isDeletedByUs && r.trackingTier < 2 && (
                  <Badge variant="outline" className="border-emerald-800 bg-emerald-950 font-normal text-emerald-300">
                    tracking
                  </Badge>
                )}
              </div>
            </TableCell>
            <TableCell>
              <div className="flex gap-1">
                {r.permalink && !r.isDryRun && (
                  <Button variant="ghost" size="icon" asChild>
                    <a href={r.permalink} target="_blank" rel="noreferrer">
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  </Button>
                )}
                {!r.isDeletedByUs && (
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={pending}
                    onClick={() => {
                      if (!confirm("Delete this from Reddit?")) return;
                      startTransition(async () => {
                        await deletePostedContent(r.id);
                        toast.success("Deleted");
                      });
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
