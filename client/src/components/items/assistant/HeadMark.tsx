/** One of the chat's own buttons, at the right of its header: a mark to press, named on a pointer's rest and to a screen reader. */
import type { MouseEvent } from "react";
import type { LucideIcon } from "lucide-react";
import { Link } from "wouter";
import { cn } from "@/lib/utils";

const MARK =
  "relative flex h-11 w-10 shrink-0 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-900/[0.06] hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40 aria-pressed:bg-slate-900/[0.06] aria-pressed:text-slate-900 sm:h-9 sm:w-9 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-slate-100 dark:aria-pressed:bg-white/10 dark:aria-pressed:text-slate-100";

/**
 * `count`: how many wait behind it, on its corner. Said in `label` too, for whoever can't see it.
 * `href`: it leads to a page, instead of doing something here.
 */
export function HeadMark({
  label,
  icon: Icon,
  count,
  href,
  pressed,
  onClick,
  className,
  testId,
}: {
  label: string;
  icon: LucideIcon;
  count?: number;
  href?: string;
  pressed?: boolean;
  onClick: (e: MouseEvent) => void;
  className?: string;
  testId: string;
}) {
  const shared = { onClick, title: label, "aria-label": label, className: cn(MARK, className), "data-testid": testId };
  const mark = (
    <>
      <Icon className="h-[18px] w-[18px]" aria-hidden />
      {!!count && (
        <span
          aria-hidden
          className="absolute right-0 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-primary px-1 text-[10px] font-bold leading-none text-white sm:-top-0.5"
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </>
  );
  return href ? (
    <Link href={href} {...shared}>
      {mark}
    </Link>
  ) : (
    <button type="button" aria-pressed={pressed} {...shared}>
      {mark}
    </button>
  );
}
