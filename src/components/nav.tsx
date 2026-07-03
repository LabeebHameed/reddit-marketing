"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Gauge,
  Package,
  Radar,
  ListChecks,
  Send,
  MessagesSquare,
  Settings,
} from "lucide-react";
import { cn } from "@/lib/utils";

const items = [
  { href: "/", label: "Dashboard", icon: Gauge },
  { href: "/products", label: "Products", icon: Package },
  { href: "/opportunities", label: "Opportunities", icon: Radar },
  { href: "/queue", label: "Approval Queue", icon: ListChecks },
  { href: "/posted", label: "Posted", icon: Send },
  { href: "/subreddits", label: "Subreddits", icon: MessagesSquare },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function Nav() {
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-1 p-3">
      {items.map(({ href, label, icon: Icon }) => {
        const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            className={cn(
              "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
              active
                ? "bg-primary/10 text-primary"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Icon className="h-4 w-4" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
