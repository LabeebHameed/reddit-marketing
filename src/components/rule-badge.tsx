import { Badge } from "@/components/ui/badge";

export type RuleSummary = {
  selfPromoPolicy: "banned" | "restricted" | "allowed" | "unknown";
  disclosureRequired: boolean;
  linkPolicy: string;
  toneNotes: string;
  redFlags: string[];
};

const POLICY_STYLES: Record<RuleSummary["selfPromoPolicy"], string> = {
  banned: "bg-red-950 text-red-300 border-red-800",
  restricted: "bg-amber-950 text-amber-300 border-amber-800",
  allowed: "bg-emerald-950 text-emerald-300 border-emerald-800",
  unknown: "bg-muted text-muted-foreground",
};

export function SelfPromoBadge({ summary }: { summary: RuleSummary | null }) {
  const policy = summary?.selfPromoPolicy ?? "unknown";
  return (
    <Badge variant="outline" className={`${POLICY_STYLES[policy]} font-normal`}>
      promo: {policy}
    </Badge>
  );
}

export function SubStatusBadge({
  status,
}: {
  status: "active" | "backed_off" | "banned" | "blocked";
}) {
  const styles: Record<typeof status, string> = {
    active: "bg-emerald-950 text-emerald-300 border-emerald-800",
    backed_off: "bg-amber-950 text-amber-300 border-amber-800",
    banned: "bg-red-950 text-red-300 border-red-800",
    blocked: "bg-muted text-muted-foreground",
  };
  return (
    <Badge variant="outline" className={`${styles[status]} font-normal`}>
      {status.replace("_", " ")}
    </Badge>
  );
}
