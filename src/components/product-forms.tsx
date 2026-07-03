"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  addKeyword,
  createProduct,
  deleteProduct,
  discoverSubreddits,
  regenerateKeywords,
  removeKeyword,
  setProductActive,
  setProductAutopilot,
  updateProduct,
  type ProductInput,
} from "@/actions/products";

function ProductFields({ initial }: { initial?: ProductInput }) {
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="name">Name</Label>
        <Input id="name" name="name" defaultValue={initial?.name} required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="description">What does it do? Who is it for?</Label>
        <Textarea
          id="description"
          name="description"
          rows={4}
          defaultValue={initial?.description}
          placeholder="Describe the problem it solves in plain language — this drives keyword generation and reply drafting."
          required
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="url">URL (optional)</Label>
        <Input id="url" name="url" type="url" defaultValue={initial?.url} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="targetAudience">Target audience (optional)</Label>
        <Input
          id="targetAudience"
          name="targetAudience"
          defaultValue={initial?.targetAudience}
          placeholder="e.g. indie hackers, small ecommerce stores"
        />
      </div>
    </>
  );
}

export function ProductCreateDialog() {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus className="mr-1 h-4 w-4" /> Add product
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add product</DialogTitle>
          <DialogDescription>
            Keyword generation and subreddit discovery start automatically after saving (requires
            the AI provider and Reddit credentials to be configured).
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          action={(fd: FormData) =>
            startTransition(async () => {
              const id = await createProduct({
                name: String(fd.get("name") ?? ""),
                description: String(fd.get("description") ?? ""),
                url: String(fd.get("url") ?? ""),
                targetAudience: String(fd.get("targetAudience") ?? ""),
              });
              setOpen(false);
              toast.success("Product created — generating keywords…");
              router.push(`/products/${id}`);
            })
          }
        >
          <ProductFields />
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? "Creating…" : "Create"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ProductEditForm({
  productId,
  initial,
  isActive,
  autopilotEnabled,
}: {
  productId: string;
  initial: ProductInput;
  isActive: boolean;
  autopilotEnabled: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  return (
    <form
      className="space-y-4"
      action={(fd: FormData) =>
        startTransition(async () => {
          await updateProduct(productId, {
            name: String(fd.get("name") ?? ""),
            description: String(fd.get("description") ?? ""),
            url: String(fd.get("url") ?? ""),
            targetAudience: String(fd.get("targetAudience") ?? ""),
          });
          toast.success("Product updated");
        })
      }
    >
      <ProductFields initial={initial} />
      <div className="flex items-center justify-between rounded-md border p-3">
        <div>
          <p className="text-sm font-medium">Autopilot for this product</p>
          <p className="text-xs text-muted-foreground">
            Only takes effect when global autopilot is also on.
          </p>
        </div>
        <Switch
          defaultChecked={autopilotEnabled}
          onCheckedChange={(v) => startTransition(() => setProductAutopilot(productId, v))}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              await setProductActive(productId, !isActive);
              toast.success(isActive ? "Product archived" : "Product reactivated");
            })
          }
        >
          {isActive ? "Archive" : "Reactivate"}
        </Button>
        <Button
          type="button"
          variant="destructive"
          disabled={pending}
          onClick={() => {
            if (!confirm("Delete this product and all its opportunities?")) return;
            startTransition(async () => {
              await deleteProduct(productId);
              router.push("/products");
            });
          }}
        >
          <Trash2 className="mr-1 h-4 w-4" /> Delete
        </Button>
      </div>
    </form>
  );
}

const KIND_LABELS = {
  match_phrase: { label: "match", className: "bg-sky-950 text-sky-300 border-sky-800" },
  search_query: { label: "search", className: "bg-violet-950 text-violet-300 border-violet-800" },
  negative: { label: "negative", className: "bg-red-950 text-red-300 border-red-800" },
} as const;

export function KeywordManager({
  productId,
  keywords,
}: {
  productId: string;
  keywords: {
    id: string;
    phrase: string;
    kind: "match_phrase" | "search_query" | "negative";
    source: string;
    isActive: boolean;
  }[];
}) {
  const [pending, startTransition] = useTransition();
  const [kind, setKind] = useState<"match_phrase" | "search_query" | "negative">("match_phrase");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {keywords.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No keywords yet — they appear here once generation finishes (make sure the worker is
            running and the AI provider is configured).
          </p>
        )}
        {keywords.map((k) => {
          const meta = KIND_LABELS[k.kind];
          return (
            <Badge
              key={k.id}
              variant="outline"
              className={`${meta.className} ${k.isActive ? "" : "opacity-40"} gap-1 font-normal`}
            >
              <span className="text-[10px] uppercase opacity-60">{meta.label}</span>
              {k.phrase}
              <button
                className="ml-0.5 opacity-60 hover:opacity-100"
                title="Remove"
                onClick={() => startTransition(() => removeKeyword(k.id, productId))}
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          );
        })}
      </div>

      <form
        className="flex gap-2"
        action={(fd: FormData) =>
          startTransition(async () => {
            const phrase = String(fd.get("phrase") ?? "").trim();
            if (!phrase) return;
            await addKeyword(productId, phrase, kind);
          })
        }
      >
        <select
          className="rounded-md border bg-transparent px-2 text-sm"
          value={kind}
          onChange={(e) => setKind(e.target.value as typeof kind)}
        >
          <option value="match_phrase">match</option>
          <option value="search_query">search</option>
          <option value="negative">negative</option>
        </select>
        <Input name="phrase" placeholder="add keyword…" className="max-w-xs" />
        <Button type="submit" variant="outline" size="sm" disabled={pending}>
          Add
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              await regenerateKeywords(productId);
              toast.success("Keyword regeneration queued");
            })
          }
        >
          <RefreshCw className="mr-1 h-3 w-3" /> Regenerate
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              await discoverSubreddits(productId);
              toast.success("Subreddit discovery queued");
            })
          }
        >
          <Search className="mr-1 h-3 w-3" /> Discover subreddits
        </Button>
      </form>
    </div>
  );
}
