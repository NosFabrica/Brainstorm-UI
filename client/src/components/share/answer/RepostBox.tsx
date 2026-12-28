/**
 * Asked before a repost goes out: what will be shared, and that it is public. Where the reader has
 * reposted it already it says so instead, with the way to undo that. Under the post, as the box an
 * answer is written in is (AnswerOpen).
 */
import { useEffect, useRef, useState } from "react";
import { Globe, Loader2, Repeat2 } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import type { AccountDisplay } from "@/accounts/display";
import { signingProblem } from "@/accounts/signing";
import { PostOnCard } from "@/components/share/answer/PostOnCard";
import { SaidUnder } from "@/components/share/answer/SaidUnder";
import { Button } from "@/components/ui/button";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { useMyRepost } from "@/hooks/useMyRepost";
import { answeringWhat } from "@/lib/answerWays";
import type { PostOn } from "@/lib/postTemplate";
import { cn } from "@/lib/utils";
import { publishRepost } from "@/services/notes";

export function RepostBox({
  me,
  on,
  sheet = false,
  onClose,
  onPublished,
}: {
  me: AccountDisplay;
  on: PostOn;
  /** On a phone it is a sheet of its own, away from the post: which is then shown in it. */
  sheet?: boolean;
  onClose: () => void;
  onPublished: (event: NostrEvent) => void;
}) {
  const profiles = useLiveProfiles([on.event.pubkey]);
  const already = useMyRepost(me.pubkey, on.event.id);
  // Undone, it is gone from what they have: what was asked of relays is still to be said.
  const [undone, setUndone] = useState<NostrEvent | null>(null);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const box = useRef<HTMLElement>(null);
  const yes = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    yes.current?.focus({ preventScroll: true });
    if (!sheet) box.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [sheet]);

  const repost = async () => {
    setSending(true);
    setProblem(null);
    try {
      onPublished(await publishRepost(on.event));
    } catch (e) {
      // Turned down at their signer is their own answer: it is asked again as it was.
      setProblem(signingProblem(e, "It wasn't reposted."));
      setSending(false);
    }
  };

  const had = undone ?? (sending ? null : already);
  return (
    <section
      ref={box}
      aria-label={answeringWhat("repost", on)}
      data-noopen=""
      data-testid="repost-box"
      className={cn(
        "space-y-3 text-left",
        !sheet && "rounded-2xl border border-brand-primary/40 bg-white p-3 shadow-sm dark:bg-slate-900 sm:p-4",
      )}
    >
      {had ? (
        <>
          <SaidUnder
            said={{ on: on.event.id, as: "repost", event: had, deleted: !!undone }}
            me={me}
            brief
            onDeleted={() => setUndone(had)}
          />
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </>
      ) : (
        <>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{answeringWhat("repost", on)}</h3>
          {sheet && (
            <div className="rounded-xl border border-border p-2.5">
              <PostOnCard on={on} profiles={profiles} />
            </div>
          )}
          {problem && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">
              {problem}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden />
              Public, under your name.{on.event.pubkey !== me.pubkey && ` ${on.author} is told.`}
            </p>
            <div className="ml-auto flex items-center gap-1">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="text-slate-600 dark:text-slate-300"
                onClick={onClose}
                disabled={sending}
              >
                Cancel
              </Button>
              <Button
                ref={yes}
                type="button"
                size="sm"
                className="rounded-full px-4"
                onClick={() => void repost()}
                disabled={sending}
                data-testid="repost-yes"
              >
                {sending ? <Loader2 className="animate-spin" /> : <Repeat2 aria-hidden />}
                {sending ? "Reposting…" : problem ? "Try again" : "Repost"}
              </Button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
