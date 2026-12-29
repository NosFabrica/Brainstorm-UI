/**
 * A post being written, or a thread of them: its words, its files, and Publish. Its files can be what
 * it is, a photo set or a video, and then it has a title and is looked over before it goes out. Kept in this browser with every
 * key (lib/postDrafts), on its writer's other devices too (services/draftSync), and sent in one press. Where a thread stops partway it goes on from there.
 * The chat is beside it for whoever asks for it (WriteFrame): it writes in an empty one, and what it
 * suggests for one with words is offered under them (PostOffers).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Globe, Loader2 } from "lucide-react";
import { useLocation } from "wouter";
import type { AccountDisplay } from "@/accounts/display";
import { signingProblem } from "@/accounts/signing";
import { AnswerWords } from "@/components/share/answer/AnswerWords";
import { ThreadWords } from "@/components/share/answer/ThreadWords";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AddRow, BeginWith } from "@/components/write/AddFiles";
import { DescribePhoto } from "@/components/write/DescribePhoto";
import { Line } from "@/components/write/Line";
import { PostMedia } from "@/components/write/PostMedia";
import { PostOffers } from "@/components/write/PostOffers";
import { PublishMedia } from "@/components/write/PublishMedia";
import { SyncMark } from "@/components/write/SyncMark";
import { KindRow, WriteFrame, type Kinds } from "@/components/write/WriteFrame";
import { useFileAdding } from "@/components/write/useFileAdding";
import { FEATURES } from "@/config/featureFlags";
import { useOnScreen } from "@/hooks/useAssistant";
import { setGoing, useGoing } from "@/lib/going";
import {
  dropPostDraft,
  fixedOf,
  keepPostDraft,
  postDraft,
  postHasAny,
  postsMet,
  usePostDrafts,
  type PostDraft,
} from "@/lib/postDrafts";
import { filesIn, missing, type PostAs, type PostFile } from "@/lib/postFiles";
import { putBack, stillFor, takenOut, used, type PostOffer } from "@/lib/postOffers";
import { POST_RULES } from "@/lib/postSync";
import { nameInText, textsOf, THREAD_MOST, type PostPerson } from "@/lib/postTemplate";
import { eventPath } from "@/lib/shareId";
import type { PieceKind } from "@/lib/turnInto";
import { cn } from "@/lib/utils";
import { sendOnLeaving, type DraftSync } from "@/services/draftSync";
import { publishNote, publishThread, type ThreadSent } from "@/services/notes";
import { goingOut, letGoOf, shownAt, stopFiles } from "@/services/postUploads";

/** What it is made as, and with. */
type Made = Pick<PostDraft, "as" | "title" | "topics" | "files">;
const madeOf = ({ as, title, topics, files }: PostDraft): Made => ({
  ...(as && { as }),
  ...(title && { title }),
  ...(topics?.length && { topics }),
  ...(files && { files }),
});

const IS_NEW: Record<PostAs, string> = {
  post: "New post",
  photos: "New photos",
  video: "New video",
  audio: "New audio",
};
const REACH: Record<PostAs, string> = {
  post: "It shows in the main feed of most Nostr apps.",
  photos: "It shows in photo apps and in Media on your profile. Many apps leave photo sets out of the main feed.",
  video: "It shows in video apps and in Media on your profile. Many apps leave videos out of the main feed.",
  audio: "It goes out as a post with a player, so most Nostr apps show it.",
};
/** Those that wait, as they are no part of it. */
const waitingOf = (files: PostFile[]) => {
  const kinds = [...new Set(files.map((f) => f.kind))];
  const [kind] = kinds;
  if (kinds.length > 1) return "Your other files aren't part of this. They're still here if you switch back.";
  return kind === "photo" && files.length > 1
    ? "Your photos aren't part of this. They're still here if you switch back."
    : `Your ${kind} isn't part of this. It's still here if you switch back.`;
};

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
  onPick: (to: PieceKind, draft: PostDraft) => void;
  /** It has been kept, under its id. */
  onKept: (id: string) => void;
}) {
  const { id } = start;
  const [, navigate] = useLocation();
  const page = useRef<HTMLDivElement>(null);
  const [texts, setTexts] = useState(() => textsOf(start));
  const [people, setPeople] = useState<PostPerson[]>(start.people);
  const [offers, setOffers] = useState<PostOffer[]>(start.offers ?? []);
  const [made, setMade] = useState<Made>(() => madeOf(start));
  const as = made.as ?? "post";
  const files = filesIn(as, made.files);
  const [describing, setDescribing] = useState<PostFile | null>(null);
  const [looking, setLooking] = useState(false);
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

  const keep = (all: string[], who: PostPerson[], how = sent, other = offers, what = made) => {
    const [text = "", ...then] = all;
    const draft = {
      id,
      text,
      people: who,
      ...what,
      ...(then.length && { then }),
      ...(how && { sent: how }),
      ...((other.length || stored?.offers) && { offers: other }),
    };
    const is = keepPostDraft(me.pubkey, draft);
    setKept(is);
    if (is && (how || postHasAny(draft))) onKept(id);
  };
  const write = (all: string[], who = people, other = offers, what = made) => {
    setTexts(all);
    setPeople(who);
    setOffers(other);
    setMade(what);
    setBefore(null);
    setProblem(null);
    setUnsent(false);
    keep(all, who, sent, other, what);
  };
  const make = (part: Made) => write(texts, people, offers, { ...made, ...part });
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
      setMade(madeOf(stored));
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
    // What is made of files begins with them.
    if (start.as) return;
    const el = fields.current.find(Boolean);
    el?.focus({ preventScroll: true });
    el?.setSelectionRange(el.value.length, el.value.length);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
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

  const fixed = fixedOf(sent);
  const adding = useFileAdding({
    me: me.pubkey,
    id,
    as,
    files,
    on: FEATURES.photos && !fixed && !sending,
    before: () => keep(texts, people),
  });
  const { coming } = adding;

  // One left empty is let go of, but for a first that has files.
  const stays = (text: string, i: number) => !!text.trim() || (i === 0 && files.length > 0);
  const said = texts.map((t) => t.trim()).filter(stays);
  const needs = missing(as, { text: said.join(""), title: made.title, files });
  const ready = !needs && !coming.length;
  const publish = async (what = made) => {
    if (sending || !ready) return;
    setGoing(name, true);
    setProblem(null);
    const who = people.filter((p) => said.some((t) => nameInText(p.name).test(t)));
    setTexts(said);
    // The empty ones go, and what is offered follows the rest up. What comes meanwhile is in the draft.
    const left = texts.reduceRight((all, text, i) => (stays(text, i) ? all : takenOut(all, i)), offers);
    const offersNow = () => postDraft(me.pubkey, id)?.offers ?? [];
    setOffers(left);
    setBefore(null);
    setMade(what);
    keep(said, who, sent, left, what);
    const [text = "", ...then] = said;
    const { files: _, ...how } = what;
    const post = { text, people: who, ...how, ...(files.length && { files }) };
    goingOut(me.pubkey, files);
    let far = out;
    try {
      // One begun as a thread is never sent as a post of its own: its first is out already.
      const all =
        then.length || sent
          ? await publishThread({ ...post, ...(then.length && { then }) }, sent, (now) => {
              far = now.out.length;
              setSentSoFar(now);
              keep(said, who, now, offersNow(), what);
            })
          : [await publishNote(post)];
      dropPostDraft(me.pubkey, id);
      // What waited with it for another kind.
      letGoOf(
        me.pubkey,
        (what.files ?? []).filter((f) => !files.includes(f)),
      );
      if (here.current) navigate(eventPath(all[0]), { replace: true });
    } catch (e) {
      // Turned down at their signer is their own answer: the words wait as they were.
      const why = signingProblem(e, far ? "The next post wasn't published." : NOT_SENT);
      if (!why && !far) goingOut(me.pubkey, files, false);
      setProblem(why);
      setUnsent(!!why);
    } finally {
      setGoing(name, false);
    }
  };

  /** A photo set or a video is looked over first. */
  const press = () => {
    if (sending || !ready) return;
    if (as === "photos" || as === "video") setLooking(true);
    else void publish();
  };

  const hasWords = texts.some((t) => t.trim());
  const begun = hasWords || !!made.files?.length || !!made.title?.trim();
  const posts = texts.length;
  useOnScreen(
    useMemo(
      () => ({ kind: "draft", id, begun: hasWords, posts, ...(made.as && { as: made.as }) }),
      [id, hasWords, posts, made.as],
    ),
  );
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
  const [wait, setWait] = useState(false);
  const pick = (to: PieceKind) => {
    adding.clearWrong();
    // Its files are what it is, or go with it: the same draft either way.
    if (to !== "article" && texts.length === 1) return make({ as: to === "post" ? undefined : to });
    // They would come to a draft that isn't here any more.
    if (coming.some((c) => c.stage !== "failed")) return setWait(true);
    stopFiles(id);
    turned.current = true;
    const [text = "", ...then] = texts;
    const { at, copy } = start;
    onPick(to, { id, at, copy, text, people, then: then.length ? then : undefined, offers, ...made });
  };
  const whole: Kinds = { ...kinds, now: as, pick: sent || sending ? undefined : pick };
  const takeOut = (file: PostFile) => {
    make({ files: (made.files ?? []).filter((f) => f !== file) });
    letGoOf(me.pubkey, [file]);
  };
  const describe = (photo: PostFile, alt: string, first = false) => {
    const all = (made.files ?? []).map((f) => (f.hash === photo.hash ? { ...f, alt } : f));
    const at = all.findIndex((f) => f.hash === photo.hash);
    make({ files: first ? [all[at], ...all.filter((_, i) => i !== at)] : all });
    setDescribing(null);
  };
  const onWay = coming.filter((c) => c.stage !== "failed");
  const settled = !onWay.length;
  useEffect(() => {
    if (settled) setWait(false);
  }, [settled]);
  const others = (made.files ?? []).filter((f) => !files.includes(f));
  const media = (files.length > 0 || coming.length > 0) && (
    <PostMedia
      me={me.pubkey}
      draft={id}
      as={as}
      files={files}
      adding={adding}
      locked={!FEATURES.photos || fixed > 0 || sending}
      onDescribe={setDescribing}
      onRemove={takeOut}
    />
  );
  const alert = wait && !settled ? "Wait for your files to be added, then switch." : adding.wrong;
  return (
    <WriteFrame
      page={page}
      title="Write a post"
      begun={begun}
      kinds={whole}
      helped={helped}
      onHelp={onHelp}
      status={
        onWay.length > 0 ? (
          `Adding ${onWay.length > 1 ? `${onWay.length} ${onWay.every((c) => c.kind === "photo") ? "photos" : "files"}` : `your ${onWay[0].kind}`}…`
        ) : kept === false ? (
          <span className="text-red-600 dark:text-red-400">Not saved: this browser's storage is full</span>
        ) : stored ? (
          <>
            Saved<span className="hidden xl:inline"> · only you can see this</span>
          </>
        ) : (
          IS_NEW[as]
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
        <Button size="sm" onClick={press} disabled={sending || !ready} data-testid="create-publish">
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
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain" {...adding.drop}>
        {adding.input}
        <KindRow {...whole} />
        <div
          className="mx-auto w-full max-w-[42rem] px-3 pb-28 pt-4 sm:px-4 md:pt-10"
          // Pressing a button here doesn't leave the words: on a phone the bar at the bottom comes back
          // as they are left (useEditingText), under the finger, and would take the tap.
          onMouseDown={(e) => {
            if ((e.target as HTMLElement).closest("button")) e.preventDefault();
          }}
        >
          {alert && (
            <p
              role="alert"
              className="mb-3 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700 dark:bg-red-500/10 dark:text-red-300"
            >
              {alert}
            </p>
          )}
          <Card className={cn("p-4 sm:p-6", adding.over && "ring-2 ring-brand-primary")}>
            {as === "post" ? (
              <>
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
                  under={media && <div className="mt-2 pb-1">{media}</div>}
                  beside={offerOf}
                  onAdd={canGoOn ? () => write([...texts, ""]) : undefined}
                  onPublish={press}
                />
                {FEATURES.photos && !fixed && !sending && <AddRow adding={adding} />}
              </>
            ) : (
              <>
                {media || <BeginWith as={as} adding={adding} />}
                {as !== "audio" && (
                  <Line
                    label="Title"
                    value={made.title ?? ""}
                    disabled={sending}
                    onChange={(title) => make({ title })}
                    onNext={() => fields.current[0]?.focus()}
                    className="mt-5 text-2xl font-bold leading-tight tracking-tight text-slate-900 dark:text-slate-100"
                  />
                )}
                <div className={as === "audio" ? "mt-4" : "mt-1.5"}>
                  <AnswerWords
                    me={me.pubkey}
                    text={texts[0]}
                    people={people}
                    label="Your words"
                    placeholder={as === "photos" ? "Say something about them" : "Say something about it"}
                    busy={sending}
                    helping={false}
                    roomy
                    rows={2}
                    field={(el) => void (fields.current[0] = el)}
                    onChange={(text, who) => write([text], who)}
                    onFocus={() => {}}
                    onPublish={press}
                  />
                </div>
                {offerOf(0)}
              </>
            )}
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
              Anyone can read this, and it's under your name. {REACH[as]}
              {texts.length > 1 && " Your signer may ask once for each post."}
              {media && " Anyone with a file's address can open it, even before you publish."}
            </span>
          </p>
          {others.length > 0 && (
            <p className="mt-2 px-1 text-sm text-slate-600 dark:text-slate-300">{waitingOf(others)}</p>
          )}
          {FEATURES.photos &&
            as === "post" &&
            whole.pick &&
            texts.length === 1 &&
            files.length > 1 &&
            files.every((f) => f.kind === "photo") && (
              <Button variant="ghost" size="sm" className="mt-1 text-brand-link" onClick={() => pick("photos")}>
                Make it a photo set instead
              </Button>
            )}
        </div>
      </main>
      {describing && (
        <DescribePhoto
          photo={{ url: shownAt(describing.url), alt: describing.alt, caption: "" }}
          title={made.title?.trim() || texts[0].trim().slice(0, 200)}
          onKeep={(alt) => describe(describing, alt)}
          onCover={
            as === "photos" && files[0]?.hash !== describing.hash ? (alt) => describe(describing, alt, true) : undefined
          }
          onClose={() => setDescribing(null)}
        />
      )}
      {looking && (as === "photos" || as === "video") && files.length > 0 && (
        <PublishMedia
          as={as}
          title={made.title ?? ""}
          text={texts[0]}
          topics={made.topics ?? []}
          files={files}
          author={me.displayName || "You"}
          onClose={() => setLooking(false)}
          onPublish={(topics) => {
            setLooking(false);
            void publish({ ...made, topics });
          }}
        />
      )}
    </WriteFrame>
  );
}
