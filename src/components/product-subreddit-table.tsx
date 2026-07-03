"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SelfPromoBadge, SubStatusBadge, type RuleSummary } from "@/components/rule-badge";
import {
  addSubredditManually,
  removeProductSubreddit,
  toggleMonitoring,
} from "@/actions/subreddits";

export function ProductSubredditTable({
  productId,
  rows,
}: {
  productId: string;
  rows: {
    subredditId: string;
    name: string;
    subscribers: number | null;
    status: "active" | "backed_off" | "banned" | "blocked";
    ruleSummary: RuleSummary | null;
    isMonitored: boolean;
    relevanceScore: number | null;
    source: string;
  }[];
}) {
  const [pending, startTransition] = useTransition();

  return (
    <div className="space-y-4">
      {rows.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Subreddit</TableHead>
              <TableHead>Members</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Self-promo</TableHead>
              <TableHead>Monitor</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.subredditId}>
                <TableCell>
                  <a
                    href={`https://reddit.com/r/${r.name}`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium hover:underline"
                  >
                    r/{r.name}
                  </a>
                  {r.source === "manual" && (
                    <span className="ml-2 text-[10px] uppercase text-muted-foreground">manual</span>
                  )}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {r.subscribers ? Intl.NumberFormat("en", { notation: "compact" }).format(r.subscribers) : "—"}
                </TableCell>
                <TableCell>
                  <SubStatusBadge status={r.status} />
                </TableCell>
                <TableCell>
                  <SelfPromoBadge summary={r.ruleSummary} />
                </TableCell>
                <TableCell>
                  <Switch
                    defaultChecked={r.isMonitored}
                    disabled={pending}
                    onCheckedChange={(v) =>
                      startTransition(() => toggleMonitoring(productId, r.subredditId, v))
                    }
                  />
                </TableCell>
                <TableCell>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={pending}
                    onClick={() =>
                      startTransition(() => removeProductSubreddit(productId, r.subredditId))
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <form
        className="flex gap-2"
        action={(fd: FormData) =>
          startTransition(async () => {
            const name = String(fd.get("name") ?? "").trim();
            if (!name) return;
            await addSubredditManually(productId, name);
            toast.success(`r/${name.replace(/^\/?r\//, "")} added — fetching rules`);
          })
        }
      >
        <Input name="name" placeholder="r/subreddit" className="max-w-xs" />
        <Button type="submit" variant="outline" size="sm" disabled={pending}>
          Add subreddit
        </Button>
      </form>
    </div>
  );
}
