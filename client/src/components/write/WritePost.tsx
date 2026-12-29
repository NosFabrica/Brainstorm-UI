/**
 * A post being written, or a thread of them: its words, and Publish. Kept in this browser with every
 * key (lib/postDrafts), on its writer's other devices too (services/draftSync), and sent in one press. Where a thread stops partway it goes on from there.
 * The chat is beside it for whoever asks for it (WriteFrame): it writes in an empty one, and what it
 * suggests for one with words is offered under them (PostOffers).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Globe, Loader2 } from "lucide-react";
import { useLocation } from "wouter";
import type { AccountDisplay } from "@/accounts/display";
import { signingProblem } from "@/accounts/signing";
import { ThreadWords } from "@/components/share/answer/ThreadWords";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PostOffers } from "@/components/write/PostOffers";
import { SyncMark } from "@/components/write/SyncMark";
import { KindRow, WriteFrame, type Kinds } from "@/components/write/WriteFrame";
import { FEATURES } from "@/config/featureFlags";
import { useOnScreen } from "@/hooks/useAssistant";
import { setGoing, useGoing } from "@/lib/going";
import {
  dropPostDraft,
  fixedOf,
  keepPostDraft,
  postDraft,
  postHasWords,
  postsMet,
  usePostDrafts,
  type PostDraft,
} from "@/lib/postDrafts";
import { putBack, stillFor, takenOut, used, type PostOffer } from "@/lib/postOffers";
import { POST_RULES } from "@/lib/postSync";
import { nameInText, textsOf, THREAD_MOST, type PostPerson } from "@/lib/postTemplate";
import { eventPath } from "@/lib/shareId";
import { sendOnLeaving, type DraftSync } from "@/services/draftSync";
import { publishNote, publishThread, type ThreadSent } from "@/services/notes";

const NOT_SENT = "It wasn't published. What you wrote is still here.";

export function WritePost({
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
  start: PostDraft;
  sync: DraftSync;
  kinds: Omit<Kinds, "now" | "pick">;
  helped: boolean;
  onHelp: (open: boolean) => void;
  /** It is to be something else, as it stands. */
  onPick: (draft: PostDraft) => void;
  /** It has been kept, under its id. */
  onKept: (id: string) => void;
}) {
  const { id } = start;
  const [, navigate] = useLocation();
  const page = useRef<HTMLDivElement>(null);
  const [texts, setTexts] = useState(() => textsOf(start));
  const [people, setPeople] = useState<PostPerson[]>(start.people);
  const [offers, setOffers] = useState<PostOffer[]>(start.offers ?? []);
  /** What stood before some of its words were taken from an offer, until it is written in again. */
  const [before, setBefore] = useState<{ texts: string[]; people: PostPerson[]; offer: PostOffer } | null>(null);
  const [kept, setKept] = useState<boolean | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [unsent, setUnsent] = useState(false);
  const stored = usePostDrafts(me.pubkey).find((d) => d.id === id);
  // And here too, for a browser that keeps nothing.
  const [sentSoFar, setSentSoFar] = useState<ThreadSent | undefined>(start.sent);
  const sent = stored?.sent ?? sentSoFar;
  const out = sent?.out.length ?? 0;
  const name = `post:${me.pubkey}:${id}`;
  const sending = useGoing(name);

  const keep = (all: string[], who: PostPerson[], how = sent, other = offers) => {
    const [text = "", ...then] = all;
    const draft = {
      id,
      text,
      people: who,
      ...(then.length && { then }),
      ...(how && { sent: how }),
      ...((other.length || stored?.offers) && { offers: other }),
    };
    const is = keepPostDraft(me.pubkey, draft);
    setKept(is);
    if (is && (how || postHasWords(draft))) onKept(id);
  };
  const write = (all: string[], who = people, other = offers) => {
    setTexts(all);
    setPeople(who);
    setOffers(other);
    setBefore(null);
    setProblem(null);
    setUnsent(false);
    keep(all, who, sent, other);
  };
  /** One of the ways offered, in place of the words it is for. */
  const use = (offer: PostOffer, way: number) => {
    const next = used(texts, offers, offer, way);
    const named = offer.people.filter((p) => !people.some((q) => q.name === p.name));
    write(next.texts, [...people, ...named], next.offers);
    setBefore({ texts, people, offer });
  };

  // Written on another device while it is open here, or by the chat beside it: every word typed here is
  // kept as it is typed, so what is kept is the newest there is.
  const [seen, setSeen] = useState(stored);
  if (stored !== seen) {
    setSeen(stored);
    // What it suggests as it is being sent is kept for what isn't.
    if (stored) setOffers(stored.offers ?? []);
    if (stored && !sending) {
      setTexts(textsOf(stored));
      setPeople(stored.people);
      if (JSON.stringify(textsOf(stored)) !== JSON.stringify(texts)) setBefore(null);
    }
  }
  // Drafted here by the chat, it has its address as one typed has.
  const told = useRef(onKept);
  useEffect(() => void (told.current = onKept));
  const isKept = !!stored;
  useEffect(() => {
    if (isKept) told.current(id);
  }, [isKept, id]);

  // The cursor at the end of what is there.
  const fields = useRef<(HTMLTextAreaElement | null)[]>([]);
  useEffect(() => {
    const el = fields.current.find(Boolean);
    el?.focus({ preventScroll: true });
    el?.setSelectionRange(el.value.length, el.value.length);
  }, []);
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

  // One left empty is let go of.
  const said = texts.map((t) => t.trim()).filter(Boolean);
  const publish = async () => {
    if (sending || !said.length) return;
    setGoing(name, true);
    setProblem(null);
    const who = people.filter((p) => said.some((t) => nameInText(p.name).test(t)));
    setTexts(said);
    // The empty ones go, and what is offered follows the rest up. What comes meanwhile is in the draft.
    const left = texts.reduceRight((all, text, i) => (text.trim() ? all : takenOut(all, i)), offers);
    const offersNow = () => postDraft(me.pubkey, id)?.offers ?? [];
    setOffers(left);
    setBefore(null);
    keep(said, who, sent, left);
    const [text, ...then] = said;
    const post = { text, people: who };
    let far = out;
    try {
      // One begun as a thread is never sent as a post of its own: its first is out already.
      const all =
        then.length || sent
          ? await publishThread({ ...post, ...(then.length && { then }) }, sent, (now) => {
              far = now.out.length;
              setSentSoFar(now);
              keep(said, who, now, offersNow());
            })
          : [await publishNote(post)];
      dropPostDraft(me.pubkey, id);
      if (here.current) navigate(eventPath(all[0]), { replace: true });
    } catch (e) {
      // Turned down at their signer is their own answer: the words wait as they were.
      const why = signingProblem(e, far ? "The next post wasn't published." : NOT_SENT);
      setProblem(why);
      setUnsent(!!why);
    } finally {
      setGoing(name, false);
    }
  };

  const fixed = fixedOf(sent);
  const begun = !!said.length;
  const posts = texts.length;
  useOnScreen(useMemo(() => ({ kind: "draft", id, begun, posts }), [id, begun, posts]));
  const offerOf = (post?: number) => {
    const offer = sending ? undefined : stillFor(offers, fixed).find((o) => o.post === post);
    return (
      offer && (
        <PostOffers
          offer={offer}
          onUse={(way) => use(offer, way)}
          onKeep={() =>
            write(
              texts,
              people,
              offers.filter((o) => o !== offer),
            )
          }
        />
      )
    );
  };

  const canGoOn = FEATURES.chatThreads && texts.length < THREAD_MOST && !!texts[texts.length - 1].trim() && !sending;
  const pick = () => {
    turned.current = true;
    const [text = "", ...then] = texts;
    onPick({ ...start, text, people, then: then.length ? then : undefined, offers });
  };
  const whole: Kinds = { ...kinds, now: "post", pick: sent || sending ? undefined : pick };
  return (
    <WriteFrame
      page={page}
      title="Write a post"
      begun={begun}
      kinds={whole}
      helped={helped}
      onHelp={onHelp}
      status={
        kept === false ? (
          <span className="text-red-600 dark:text-red-400">Not saved: this browser's storage is full</span>
        ) : stored ? (
          <>
            Saved<span className="hidden xl:inline"> · only you can see this</span>
          </>
        ) : (
          "New post"
        )
      }
      // Some of a thread is out: the rest of it goes out from here.
      mark={
        stored &&
        !stored.sent && (
          <SyncMark
            me={me.pubkey}
            id={id}
            there={postsMet(me.pubkey).drafts[id]?.words === POST_RULES.wordsOf(stored)}
            sync={sync}
          />
        )
      }
      publish={
        <Button
          size="sm"
          onClick={() => void publish()}
          disabled={sending || !said.length}
          data-testid="create-publish"
        >
          {sending ? (
            <>
              <Loader2 className="animate-spin" aria-hidden /> Publishing
              {texts.length > 1 ? ` ${Math.min(out + 1, texts.length)} of ${texts.length}…` : "…"}
            </>
          ) : sent ? (
            "Continue"
          ) : unsent ? (
            "Try again"
          ) : said.length > 1 ? (
            `Publish all ${said.length}`
          ) : (
            "Publish"
          )}
        </Button>
      }
    >
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <KindRow {...whole} />
        <div className="mx-auto w-full max-w-[42rem] px-3 pb-28 pt-4 sm:px-4 md:pt-10">
          <Card
            className="p-4 sm:p-6"
            // Pressing a button in it doesn't leave the words: on a phone the bar at the bottom comes back
            // as they are left (useEditingText), under the finger, and would take the tap.
            onMouseDown={(e) => {
              if ((e.target as HTMLElement).closest("button")) e.preventDefault();
            }}
          >
            <ThreadWords
              me={me}
              texts={texts}
              people={people}
              out={out}
              fixed={fixed}
              sending={sending}
              roomy
              label="Your post"
              placeholder="What's on your mind?"
              fields={fields}
              onWrite={(text, who, i) =>
                write(
                  texts.map((was, at) => (at === i ? text : was)),
                  who,
                )
              }
              onTakeOut={(i) =>
                write(
                  texts.filter((_, at) => at !== i),
                  people,
                  takenOut(offers, i),
                )
              }
              beside={offerOf}
              onAdd={canGoOn ? () => write([...texts, ""]) : undefined}
              onPublish={() => void publish()}
            />
            {offerOf()}
            {before && !sending && (
              <p className="mt-2 flex items-center gap-1 text-sm text-slate-600 dark:text-slate-300">
                <span role="status">Your post was changed.</span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-brand-link"
                  onClick={() => write(before.texts, before.people, putBack(offers, before.offer))}
                >
                  Undo
                </Button>
              </p>
            )}
            {problem && (
              <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">
                {problem}
              </p>
            )}
            {out > 0 && !sending && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <p role="status" className="text-sm text-slate-600 dark:text-slate-300">
                  {out} of {texts.length} published. The rest are still here.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    // What is out stays out: the thread ends there.
                    dropPostDraft(me.pubkey, id);
                    navigate(eventPath(sent!.out[0]), { replace: true });
                  }}
                >
                  Stop here
                </Button>
              </div>
            )}
          </Card>
          <p className="mt-3 flex items-start gap-1.5 px-1 text-sm text-slate-500 dark:text-slate-400">
            <Globe className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>
              Anyone can read this, and it's under your name. It shows in the main feed of most Nostr apps.
              {texts.length > 1 && " Your signer may ask once for each post."}
            </span>
          </p>
        </div>
      </main>
    </WriteFrame>
  );
}
