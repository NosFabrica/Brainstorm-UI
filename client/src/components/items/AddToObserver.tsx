/**
 * The way from a team's page into the reader's own paper. It adds to a paper they
 * have, and only says what stands in the way otherwise: it is in there already, the paper holds
 * as many as it can, or there is no paper yet. A locked paper stays locked until it's pressed,
 * so no signer is asked for a page that was only opened.
 */
import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { Check, Loader2, Newspaper, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useObserverSchedule } from "@/hooks/useObserverSchedule";
import { standing, withTeam } from "@/lib/frontPage/addToObserver";
import { observerMasthead } from "@/lib/frontPage/readerSettings";
import type { TaskTags } from "@/lib/scheduledTasks";
import { updateObserverSchedule } from "@/services/observerSchedule";

const FRONT_PAGE = "/front-page";

export function AddToObserver({ team }: { team: string }) {
  const reader = useActiveAccountDisplay()?.pubkey;
  // Whose and which: another account or another team's page starts from its own answer.
  return reader ? <Adding key={`${reader} ${team}`} team={team} /> : null;
}

function Adding({ team }: { team: string }) {
  const schedule = useObserverSchedule({ mayAsk: false });
  const shown = schedule.status === "ready" ? schedule.doc : null;
  // What the last press came to, until the schedule on show is a newer one than it was pressed on.
  const [last, setLast] = useState<{ on: TaskTags | null; doc: TaskTags | null } | null>(null);
  const [save, setSave] = useState<{ saving: boolean; error: string | null }>({ saving: false, error: null });
  const pressed = last && (!shown || last.on === shown) ? last : null;
  const doc = pressed ? pressed.doc : shown;
  const stands = doc ? standing(doc, team) : "open";

  // The button goes once it has done its work: a keyboard goes on from what it came to.
  const answer = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (last) answer.current?.focus();
  }, [last]);

  const add = async () => {
    setSave({ saving: true, error: null });
    const outcome = await updateObserverSchedule((tags) => withTeam(tags, team), { existingOnly: true });
    if (outcome.success) setLast({ on: shown, doc: outcome.doc ?? null });
    setSave({
      saving: false,
      error: outcome.success || outcome.cancelled ? null : (outcome.error ?? "Couldn't save it to your Observer."),
    });
  };

  if (schedule.status === "loading" || schedule.status === "unreadable") return null;
  if (schedule.status === "none" || (pressed && !pressed.doc)) {
    return (
      <Button asChild variant="outline" className="h-11 w-full sm:w-auto" data-testid="add-to-observer">
        <Link href={FRONT_PAGE}>
          <Newspaper aria-hidden="true" />
          Set up my Observer
        </Link>
      </Button>
    );
  }

  const name = doc && observerMasthead(doc);
  const link = "font-medium text-brand-link hover:underline";
  return (
    <div className="w-full space-y-1.5 sm:w-auto" data-testid="add-to-observer">
      {stands === "open" && (
        <Button onClick={() => void add()} disabled={save.saving} className="h-11 w-full max-w-full sm:w-auto">
          {save.saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
          <span className="truncate">Add to {name ?? "my Observer"}</span>
        </Button>
      )}
      <div role="status">
        {stands !== "open" && (
          <p ref={answer} tabIndex={-1} className="text-sm text-muted-foreground focus:outline-none">
            {stands === "added" ? (
              <>
                <Check className="mr-1 inline h-4 w-4 text-brand-accent" aria-hidden="true" />
                <span className="font-medium text-foreground">In {name ?? "your Observer"}</span>.{" "}
                <Link href={FRONT_PAGE} className={link}>
                  Your paper
                </Link>
              </>
            ) : (
              <>
                {name ?? "Your Observer"} follows five teams already.{" "}
                <Link href={FRONT_PAGE} className={link}>
                  Make room
                </Link>
              </>
            )}
          </p>
        )}
      </div>
      {save.error && (
        <p role="alert" className="text-sm text-destructive">
          {save.error}
        </p>
      )}
    </div>
  );
}
