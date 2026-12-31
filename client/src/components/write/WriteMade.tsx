/**
 * An event or a poll being made on the Create page: its title or question, a field for each part of it,
 * what it still needs, and a look at how it will be shown before it is published. Kept as a post is,
 * with every key (lib/postDrafts). What Brainstorm suggests for it is shown above it, whole, and
 * nothing of the writer's changes until they use it.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Globe } from "lucide-react";
import { useLocation } from "wouter";
import type { AccountDisplay } from "@/accounts/display";
import { signingProblem } from "@/accounts/signing";
import { BrainLogo } from "@/components/BrainLogo";
import { MadeDetails, MadeLook, madeSeen } from "@/components/share/MadeParts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { LastLook } from "@/components/write/LastLook";
import { Line } from "@/components/write/Line";
import { PostSyncMark, SavedStatus } from "@/components/write/SavedMark";
import { KindRow, WriteFrame, type Kinds } from "@/components/write/WriteFrame";
import { useOnScreen } from "@/hooks/useAssistant";
import { setGoing, useGoing } from "@/lib/going";
import { problemWith, type MadeWords } from "@/lib/making";
import { dropPostDraft, keepPostDraft, postHasAny, usePostDrafts, type PostDraft } from "@/lib/postDrafts";
import { eventPath } from "@/lib/shareId";
import type { MadePost, PieceKind } from "@/lib/turnInto";
import { sendOnLeaving, type DraftSync } from "@/services/draftSync";
import { publishMade } from "@/services/notes";

const SAYS = {
  event: {
    title: "Make an event",
    isNew: "New event",
    line: "Title",
    reach: "It shows in calendar apps. Many other apps leave events out of the main feed.",
    look: "Check the day and time: you can't change it here once it's out.",
  },
  poll: {
    title: "Make a poll",
    isNew: "New poll",
    line: "Question",
    reach: "Not every Nostr app shows polls.",
    look: "You can't change it once it's out, as people may have voted.",
  },
} as const;

export function WriteMade({
  me,
  start,
  sync,
  kinds,
  helped,
  onHelp,
  onPick,
  onKept,
}: {
  me: AccountDisplay;
  start: MadePost;
  sync: DraftSync;
  kinds: Omit<Kinds, "now" | "pick">;
  helped: boolean;
  onHelp: (open: boolean) => void;
  /** It is to be something else, as it stands. */
  onPick: (to: PieceKind, draft: MadePost) => void;
  /** It has been kept, under its id. */
  onKept: (id: string) => void;
}) {
  const { id } = start;
  const [, navigate] = useLocation();
  const page = useRef<HTMLDivElement>(null);
  const [words, setWords] = useState<MadeWords>({ text: start.text, makes: start.makes });
  const [suggested, setSuggested] = useState(start.suggested);
  /** What stood before a suggestion was used, until it is changed again. */
  const [before, setBefore] = useState<{ words: MadeWords; suggested: MadeWords } | null>(null);
  const [kept, setKept] = useState<boolean | null>(null);
  const [looking, setLooking] = useState(false);
  const stored = usePostDrafts(me.pubkey).find((d) => d.id === id);
  const name = `made:${me.pubkey}:${id}`;
  const sending = useGoing(name);
  const { text, makes } = words;
  const says = SAYS[makes.what];

  const write = (next: MadeWords, other: MadeWords | null = suggested ?? null) => {
    setWords(next);
    setSuggested(other ?? undefined);
    setBefore(null);
    const draft: Omit<PostDraft, "at"> = { id, people: [], ...next, ...(other && { suggested: other }) };
    const is = keepPostDraft(me.pubkey, draft);
    setKept(is);
    if (is && postHasAny(draft)) onKept(id);
  };

  // Changed on another device while it is open here, or by the chat beside it: what is typed here is
  // kept as it is typed, so what is kept is the newest there is.
  const [seen, setSeen] = useState(stored);
  if (stored !== seen) {
    setSeen(stored);
    if (stored?.makes) {
      const now = { text: stored.text, makes: stored.makes };
      setSuggested(stored.suggested);
      if (JSON.stringify(now) !== JSON.stringify(words)) {
        setWords(now);
        setBefore(null);
      }
    }
  }
  // Drafted here by the chat, it has its address as one typed has.
  const told = useRef(onKept);
  useEffect(() => void (told.current = onKept));
  const isKept = !!stored;
  useEffect(() => {
    if (isKept) told.current(id);
  }, [isKept, id]);

  // Gone from the page, it goes on being sent, and takes nobody anywhere.
  const here = useRef(true);
  const turned = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      if (!turned.current) sendOnLeaving(me.pubkey);
    };
  }, [me.pubkey]);

  const begun = postHasAny(words);
  const needs = problemWith(words, Date.now() / 1000);
  const publish = async () => {
    setGoing(name, true);
    try {
      const sent = await publishMade({ ...words, key: id });
      dropPostDraft(me.pubkey, id);
      if (here.current) navigate(eventPath(sent), { replace: true });
    } catch (e) {
      const not = "It wasn't published. What you wrote is still here.";
      throw new Error(signingProblem(e, not) ?? not);
    } finally {
      setGoing(name, false);
    }
  };

  useOnScreen(
    useMemo(() => ({ kind: "making", what: makes.what, id, title: text, begun }), [makes.what, id, text, begun]),
  );
  const whole: Kinds = {
    ...kinds,
    now: makes.what,
    pick: sending
      ? undefined
      : (to) => {
          turned.current = true;
          onPick(to, { id, at: start.at, copy: start.copy, people: [], ...words, ...(suggested && { suggested }) });
        },
  };
  const first = useRef<HTMLDivElement>(null);
  return (
    <WriteFrame
      page={page}
      title={says.title}
      begun={begun}
      kinds={whole}
      held={!looking}
      helped={helped}
      onHelp={onHelp}
      status={<SavedStatus kept={kept} stored={!!stored} isNew={says.isNew} />}
      mark={stored && <PostSyncMark me={me.pubkey} draft={stored} sync={sync} />}
      publish={
        <Button size="sm" onClick={() => setLooking(true)} disabled={sending || !!needs} data-testid="create-publish">
          Publish
        </Button>
      }
    >
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <KindRow {...whole} />
        <div className="mx-auto w-full max-w-[42rem] px-3 pb-28 pt-4 sm:px-4 md:pt-10">
          {suggested && !sending && (
            <section
              aria-label="Brainstorm suggests"
              className="mb-3 rounded-2xl p-3"
              style={{ background: "rgb(16 185 129 / 0.12)" }}
              data-offered
              data-testid="made-offer"
            >
              <p className="flex items-center gap-1.5 px-1 pb-2 text-sm font-medium text-slate-700 dark:text-slate-200">
                <span aria-hidden className="flex">
                  <BrainLogo size={14} />
                </span>
                Brainstorm suggests
              </p>
              <Card className="p-3.5">
                <MadeLook words={suggested} />
              </Card>
              <div className="mt-2 flex gap-2">
                <Button
                  size="sm"
                  onClick={() => {
                    write(suggested, null);
                    setBefore({ words, suggested });
                  }}
                >
                  Use this
                </Button>
                <Button size="sm" variant="ghost" onClick={() => write(words, null)}>
                  Keep mine
                </Button>
              </div>
            </section>
          )}
          <Card className="p-4 sm:p-6">
            <Line
              label={says.line}
              value={text}
              autoFocus={!text}
              disabled={sending}
              onChange={(next) => write({ text: next, makes })}
              onNext={() => first.current?.querySelector<HTMLElement>("input, textarea")?.focus()}
              className="text-2xl font-bold leading-tight tracking-tight text-slate-900 dark:text-slate-100"
            />
            <div ref={first} className="mt-5">
              <MadeDetails words={words} onChange={(change) => write({ ...words, ...change })} roomy />
            </div>
            {before && (
              <p className="mt-3 flex items-center gap-1 text-sm text-slate-600 dark:text-slate-300">
                <span role="status">Your {makes.what} was changed.</span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-brand-link"
                  onClick={() => write(before.words, before.suggested)}
                >
                  Undo
                </Button>
              </p>
            )}
            {begun && needs && (
              <p role="status" className="mt-4 text-sm font-medium text-amber-700 dark:text-amber-400">
                {needs}
              </p>
            )}
          </Card>
          <p className="mt-3 flex items-start gap-1.5 px-1 text-sm text-slate-500 dark:text-slate-400">
            <Globe className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>
              It's public, under your name. {madeSeen(makes)} {says.reach}
            </span>
          </p>
        </div>
      </main>
      {looking && (
        <LastLook
          title={`Publish this ${makes.what}?`}
          says={`It's public, under your name. ${madeSeen(makes)}`}
          note={says.look}
          go="Publish now"
          onClose={() => setLooking(false)}
          onPublish={publish}
        >
          <MadeLook words={words} />
        </LastLook>
      )}
    </WriteFrame>
  );
}
