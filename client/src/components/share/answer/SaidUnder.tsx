import { useMemo, useState } from "react";
import { Link } from "wouter";
import { Check, Loader2, Trash2 } from "lucide-react";
import type { AccountDisplay } from "@/accounts/display";
import { signingProblem } from "@/accounts/signing";
import { EmbeddedNoteCard } from "@/components/share/EmbeddedNoteCard";
import { Button } from "@/components/ui/button";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { saidDeleted, type SaidHere } from "@/lib/answerBox";
import { mentionPubkeysFromContent } from "@/lib/noteRefs";
import { eventPath } from "@/lib/shareId";

/** What was just published: an answer as it reads in the conversation, a quote or a repost by its link; with Delete. */
export function SaidUnder({
  said: { event, as, thread: all, deleted },
  me,
  brief,
  onDeleted = () => saidDeleted(event.id),
}: {
  said: SaidHere;
  me: AccountDisplay;
  /** In a line, without what was said. */
  brief: boolean;
  /** Relays took the request to delete it. */
  onDeleted?: () => void;
}) {
  const thread = useMemo(() => all ?? [event], [all, event]);
  const [asked, setAsked] = useState(false);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const named = useMemo(() => thread.flatMap((e) => mentionPubkeysFromContent(e.content)), [thread]);
  const profiles = useLiveProfiles(named);
  const repost = as === "repost";
  const many = thread.length > 1;
  if (deleted)
    return (
      <p
        className="rounded-xl border border-border p-3 text-sm text-slate-600 dark:text-slate-300"
        data-testid="answer-deleted"
      >
        Relays were asked to {repost ? "remove" : "delete"} your {many ? "thread" : as}. Copies may remain on relays
        that don&apos;t follow the request.
      </p>
    );
  const remove = async () => {
    setWorking(true);
    setProblem(null);
    try {
      const { deletePost } = await import("@/services/notes");
      await deletePost(...thread);
      onDeleted();
    } catch (e) {
      setProblem(signingProblem(e, "Relays couldn't be asked just now. Try again."));
      setWorking(false);
    }
  };
  return (
    <div data-testid="answer-said" role="status">
      <div className="flex min-h-9 flex-wrap items-center gap-x-1 text-xs text-slate-600 dark:text-slate-300">
        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
        <span className="font-semibold">
          {repost
            ? "Reposted"
            : as === "quote"
              ? `Quoted${many ? `, in ${thread.length} posts` : ""}`
              : brief
                ? as === "reply"
                  ? `Replied${many ? `, in ${thread.length} posts` : ""}`
                  : "Commented"
                : `Your ${many ? "thread" : as} is published`}
        </span>
        <Button size="sm" variant="ghost" className="h-9 px-2 text-xs" asChild>
          <Link href={eventPath(event)}>See it</Link>
        </Button>
        {!asked && (
          <Button size="sm" variant="ghost" className="h-9 px-2 text-xs" onClick={() => setAsked(true)}>
            {repost ? "Undo" : "Delete"}
          </Button>
        )}
      </div>
      {asked && (
        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span>Relays are asked to remove {many ? "them" : "it"}. Most do, but copies may remain.</span>
          <Button size="sm" variant="destructive" onClick={() => void remove()} disabled={working}>
            {working ? <Loader2 className="animate-spin" /> : <Trash2 />}{" "}
            {repost ? "Undo repost" : many ? `Delete all ${thread.length}` : "Delete it"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setAsked(false)} disabled={working}>
            {many ? "Keep them" : "Keep it"}
          </Button>
        </div>
      )}
      {problem && (
        <p role="alert" className="mb-2 text-xs text-red-700 dark:text-red-300">
          {problem}
        </p>
      )}
      {as !== "quote" && !repost && !brief && (
        <div className="space-y-2">
          {thread.map((one) => (
            <EmbeddedNoteCard
              key={one.id}
              event={one}
              author={{ display_name: me.displayName, picture: me.picture, nip05: me.nip05 }}
              profiles={profiles}
              href={eventPath(one)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
