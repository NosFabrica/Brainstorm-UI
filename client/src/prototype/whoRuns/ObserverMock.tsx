/**
 * PROTOTYPE, throwaway. Not for merging as it is.
 *
 * The question: what does someone meeting The Observer for the first time need said, before they
 * press Print? Today the page says what the paper is in one line and starts at once. It doesn't
 * say whose AI key pays, that the paper is posted where anyone can read it, what a paper looks
 * like, or why the schedule is locked.
 *
 * Two drawings of the page before a first print, side by side on /dev/who-runs: as it is, and
 * with three things proposed:
 *
 *   1  who runs it, beside the Print button: the chat's line, following the publish switch
 *   2  a first-time state: a paper to look at, what it's made from, how long it takes
 *   3  one plain sentence under the publish switch and on the locked schedule
 *
 * Nothing here prints, publishes or unlocks: the buttons are drawn to be looked at. The real
 * page (pages/FrontPagePage) is not changed.
 */
import { useState } from "react";
import { AlarmClock, ChevronDown, Globe, Info, MonitorSmartphone, Newspaper, PenLine, Wallet } from "lucide-react";
import { BrainLogo } from "@/components/BrainLogo";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

const PROVIDER = "Anthropic";

/** A number in a ring, tying a part of the drawing to the proposal it belongs to. */
function Mark({ n }: { n: number }) {
  return (
    <span
      className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-amber-500 text-[10px] font-bold text-white"
      title={`Proposal ${n}`}
    >
      {n}
    </span>
  );
}

/** Proposal 1: the chat's line and rows, answered for a print from this tab. */
function WhoPrints({ publish }: { publish: boolean }) {
  const rows = [
    { label: "Pays", says: `Your ${PROVIDER} key`, Icon: Wallet },
    {
      label: "Signs",
      says: publish ? "You, when the paper is published" : "No one: this paper isn't published",
      Icon: PenLine,
    },
    { label: "Runs", says: "In this tab, while it's open", Icon: MonitorSmartphone },
  ];
  return (
    <Popover>
      <PopoverTrigger className="inline-flex items-start gap-1 text-left text-xs text-slate-500 hover:text-brand-link dark:text-slate-400">
        <span>
          Runs in this tab · your {PROVIDER} key · {publish ? "published to your Observer" : "kept to you"}
        </span>
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <p className="pb-2 text-xs font-medium text-slate-500 dark:text-slate-400">Who runs this</p>
        <dl className="space-y-2 text-sm">
          {rows.map(({ label, says, Icon }) => (
            <div key={label} className="flex items-start gap-2">
              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
              <dt className="w-12 shrink-0 text-slate-500 dark:text-slate-400">{label}</dt>
              <dd className="min-w-0 text-slate-800 dark:text-slate-100">{says}</dd>
            </div>
          ))}
        </dl>
      </PopoverContent>
    </Popover>
  );
}

/** The page's top card, as the real one draws it: what the paper is, and the controls that print it. */
function PrintCard({ proposed }: { proposed: boolean }) {
  const [publish, setPublish] = useState(true);
  const [effort, setEffort] = useState<"standard" | "deep">("standard");
  return (
    <Card accent className="relative overflow-hidden p-4">
      <div className="flex flex-col gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-primary to-brand-accent text-white shadow-lg shadow-brand-primary/30">
            <Newspaper className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h3 className="font-display text-lg font-semibold tracking-tight text-foreground">The Observer</h3>
            <p className="text-sm text-muted-foreground">Today on Nostr, through your web of trust.</p>
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm">
            claude-opus-5-5 <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden />
          </div>
          <span className="text-xs text-muted-foreground">Writing effort</span>
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm">
            {(["standard", "deep"] as const).map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => setEffort(e)}
                className={cn(
                  "rounded-md px-2 py-1 capitalize",
                  effort === e ? "bg-background font-medium shadow-sm" : "text-muted-foreground",
                )}
              >
                {e}
              </button>
            ))}
          </div>
          <Button size="lg" className="w-full">
            <span aria-hidden className="mr-2 flex">
              <BrainLogo size={16} mono />
            </span>
            Print today&apos;s paper
          </Button>
          {proposed && (
            <div className="flex items-start gap-1.5">
              <Mark n={1} />
              <WhoPrints publish={publish} />
            </div>
          )}
          <label className="flex cursor-pointer items-center justify-between gap-3 pt-1 text-sm text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <Globe className="h-3.5 w-3.5" aria-hidden /> Publish to my Observer
            </span>
            <Switch checked={publish} onCheckedChange={setPublish} />
          </label>
          {proposed && (
            <p className="flex items-start gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <Mark n={3} />
              <span>
                {publish
                  ? "Each paper is also posted to your public Observer page. Anyone with the link can read it."
                  : "Only you see this paper. Nothing is posted."}
              </span>
            </p>
          )}
        </div>
      </div>
    </Card>
  );
}

/** The schedule while it is still encrypted, which is how a reader first meets it. */
function LockedSchedule({ proposed }: { proposed: boolean }) {
  return (
    <Card className="flex items-center gap-3 p-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
        <AlarmClock className="h-4 w-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground">Morning paper</p>
        {proposed ? (
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <Mark n={3} />
            <span>
              Print it for you each morning. Your schedule is private to you: unlock to see or change it, and your
              signer asks once.
            </span>
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">Encrypted to your account</p>
        )}
      </div>
      <Button variant="outline" size="sm">
        Unlock
      </Button>
    </Card>
  );
}

/** A paper drawn small, in bars: enough to say "a newspaper's front page", and nobody's words. */
function SamplePaper() {
  const bar = "rounded-sm bg-slate-300 dark:bg-slate-600";
  return (
    <div
      aria-hidden
      className="w-28 shrink-0 rounded-md border border-border bg-white p-2 shadow-sm dark:bg-slate-900"
      style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
    >
      <p className="border-b border-slate-300 pb-1 text-center text-[8px] font-bold tracking-wide text-slate-700 dark:border-slate-600 dark:text-slate-200">
        The Nostr Observer
      </p>
      <div className={cn(bar, "mt-1.5 h-2 w-full bg-slate-500 dark:bg-slate-400")} />
      <div className={cn(bar, "mt-1 h-2 w-3/4 bg-slate-500 dark:bg-slate-400")} />
      <div className="mt-1.5 grid grid-cols-2 gap-1.5">
        <div className="space-y-1">
          {[100, 90, 100, 70, 95].map((w, i) => (
            <div key={i} className={cn(bar, "h-1")} style={{ width: `${w}%` }} />
          ))}
        </div>
        <div className="space-y-1">
          <div className="h-7 w-full rounded-sm bg-brand-primary/20" />
          {[100, 80].map((w, i) => (
            <div key={i} className={cn(bar, "h-1")} style={{ width: `${w}%` }} />
          ))}
        </div>
      </div>
    </div>
  );
}

/** Proposal 2: what a reader gets and how long it takes, where today there is an empty page. */
function FirstPaper() {
  return (
    <Card className="flex items-start gap-3 p-3">
      <SamplePaper />
      <div className="min-w-0 space-y-1.5">
        <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
          <Mark n={2} /> No paper yet today
        </p>
        <p className="text-xs text-muted-foreground">
          Your paper is a front page written from what the people you follow, and the people they follow, posted in the
          last 24 hours. Every quote links to the post it came from.
        </p>
        <p className="text-xs text-muted-foreground">
          Press Print and it&apos;s ready in a few minutes. You can keep browsing while it&apos;s written.
        </p>
        <p className="text-[11px] text-amber-700 dark:text-amber-400">
          To settle: the time to say (measured from real prints), and whether to show a real sample edition.
        </p>
      </div>
    </Card>
  );
}

/** The Observer's page before a first print: as it is, or with the three proposals drawn in. */
export function ObserverPageMock({ proposed }: { proposed: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      <PrintCard proposed={proposed} />
      <LockedSchedule proposed={proposed} />
      {proposed ? (
        <FirstPaper />
      ) : (
        <p className="rounded-lg border border-dashed border-border p-3 text-center text-xs text-slate-400">
          Nothing else is on the page before a first print.
        </p>
      )}
    </div>
  );
}
