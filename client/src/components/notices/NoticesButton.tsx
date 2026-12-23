/** The bell in every page's header, signed in: how many replies, comments, quotes, mentions and reposts are new. */
import { Bell } from "lucide-react";
import { Link, useLocation } from "wouter";
import { FEATURES } from "@/config/featureFlags";
import { useNoticeCount } from "@/lib/noticePrefs";
import { cn } from "@/lib/utils";

export function NoticesButton() {
  const [location] = useLocation();
  const count = useNoticeCount();
  if (!FEATURES.notices) return null;
  const active = location.startsWith("/notifications");
  return (
    <Link
      href="/notifications"
      aria-label={count ? `Notifications, ${count} new` : "Notifications"}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors",
        active
          ? "bg-brand-primary/[0.09] text-brand-primary dark:text-brand-link"
          : "text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white",
      )}
      data-testid="nav-notifications"
    >
      <Bell className="h-5 w-5" aria-hidden />
      {count > 0 && (
        <span
          aria-hidden
          className="absolute right-0.5 top-0.5 inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-brand-primary px-1 text-[10px] font-bold text-white ring-2 ring-white dark:ring-slate-950"
          data-testid="notices-badge"
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}
