/**
 * "I'm going" — the one thing you'd do next with an upcoming event, kept on
 * Nostr. Publishes a NIP-52 RSVP under the reader's key, reads it back on
 * later visits ("Going"), and a second tap withdraws it. Signed out it is
 * the sign-in door; the event's own host never sees it. Sits inside rows
 * that are links, so every tap stops there. `maybe` puts Maybe beside it.
 */
import { useLocation } from "wouter";
import { CalendarCheck, CalendarPlus, Loader2 } from "lucide-react";
import { useRsvp, type Answered, type Rsvp } from "@/hooks/useRsvp";
import { cn } from "@/lib/utils";

type CalendarLike = { id: string; kind: number; pubkey: string; tags: string[][] };
interface Look {
  size?: "sm" | "md" | "pill";
  className?: string;
  maybe?: boolean;
  /** What it is for, said to a screen reader where there are several on a page. */
  of?: string;
}

const SIZES = {
  sm: "gap-1 rounded-full px-2.5 py-1 text-[11px]",
  md: "gap-1.5 rounded-xl px-4 py-2 text-sm",
  pill: "h-9 gap-1.5 rounded-full px-3 text-sm",
};
const QUIET =
  "border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-brand-deep dark:text-brand-link hover:border-brand-accent/40 hover:bg-brand-primary/5";
const GOING =
  "border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300";
const MIGHT =
  "border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300";

export function RsvpButtons({ rsvp, size = "sm", className, maybe, of }: Look & { rsvp: Rsvp }) {
  const [, setLocation] = useLocation();
  const { said, sending, signedIn } = rsvp;
  const answer = (status: Answered, says: string, look: string, testId: string) => {
    const on = said === status;
    const Icon = sending === status ? Loader2 : status === "tentative" ? null : on ? CalendarCheck : CalendarPlus;
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          if (signedIn) void rsvp.say(status);
          else setLocation("/login");
        }}
        disabled={!!sending}
        aria-pressed={on}
        aria-label={of ? `${says}: ${of}` : undefined}
        title={on ? `You said ${says.toLowerCase()} — tap to withdraw` : signedIn ? "RSVP on Nostr" : "Sign in to RSVP"}
        className={cn(
          "inline-flex items-center font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent/40 disabled:opacity-70",
          SIZES[size],
          look,
          className,
        )}
        data-testid={testId}
      >
        {Icon && (
          <Icon
            aria-hidden
            className={cn(size === "sm" ? "h-3 w-3" : "h-4 w-4", sending === status && "animate-spin")}
          />
        )}
        {says}
      </button>
    );
  };
  if (rsvp.own) return null;
  const going = said === "accepted";
  const first =
    size === "sm" || said === "tentative" ? QUIET : "bg-brand-primary text-white hover:bg-brand-primary-hover";
  return (
    <>
      {answer("accepted", going ? "Going" : "I'm going", going ? GOING : first, "event-rsvp")}
      {maybe && answer("tentative", "Maybe", said === "tentative" ? MIGHT : QUIET, "event-rsvp-maybe")}
    </>
  );
}

export function RsvpButton({ event, ...look }: Look & { event: CalendarLike }) {
  return <RsvpButtons rsvp={useRsvp(event)} {...look} />;
}
