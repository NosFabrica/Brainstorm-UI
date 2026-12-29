/**
 * What the Brainstorm Assistant's chat shows of a post it drafted (lib/assistant/posts
 * `draft_post`): a post, a thread, a reply, a comment or a quote, as it will look, with what it is for beside
 * it and where it goes under it. It is the person's to read over, change, and publish under their
 * own name; nothing is published until they press Publish.
 */
import { useId, useState, type MouseEvent } from "react";
import { Link } from "wouter";
import type { NostrEvent } from "nostr-tools";
import { Check, ChevronDown, Globe, Loader2, PenLine, Plus, Trash2, X } from "lucide-react";
import type { HeldPost } from "@/components/items/assistant/conversationStore";
import { Voiced } from "@/components/items/assistant/Voiced";
import { MadeCard, PublishedMade } from "@/components/items/assistant/making/MadeCard";
import { PostOnCard as On, Said, type Profiles } from "@/components/share/answer/PostOnCard";
import { DefaultAvatarImg } from "@/components/share/DefaultAvatarImg";
import { NoteContent } from "@/components/share/NoteContent";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { FEATURES } from "@/config/featureFlags";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { nameOf } from "@/lib/displayName";
import { isMade } from "@/lib/making";
import { POLL_KIND } from "@/lib/polls";
import {
  nameInText,
  postKindOf,
  textsOf,
  THREAD_MOST,
  unpicked,
  type PersonChoice,
  type PostKind,
  type PostPerson,
  type PostWords,
} from "@/lib/postTemplate";
import { eventPath } from "@/lib/shareId";
import { cn } from "@/lib/utils";

/** Of a thread, how many posts show before the rest are asked for. */
const SHOWN = 3;

const NAMES: Record<PostKind, string> = { post: "Post", reply: "Reply", comment: "Comment", quote: "Quote" };
const MADE = { event: "Event", poll: "Poll" };
/** The words as they were drafted, their names and hashtags marked as they will be. */
function Words({ text, people = [] }: Pick<PostWords, "text" | "people">) {
  const tied = people.filter((p) => p.pubkey).map((p) => p.name.toLocaleLowerCase());
  // The names it has that are somebody, whole, and its hashtags: the rest is words.
  const names = people
    .filter((p) => p.pubkey)
    .sort((a, b) => b.name.length - a.name.length)
    .map((p) => nameInText(p.name).source);
  const marks = new RegExp(`(${[...names, "(?<![^\\s])#[\\p{L}\\p{N}_]+"].join("|")})`, "giu");
  return (
    <p
      className="whitespace-pre-wrap break-words text-[15px] leading-snug text-slate-800 dark:text-slate-100"
      data-testid="assistant-post-says"
    >
      {text.split(marks).map((part, i) =>
        part.startsWith("#") || tied.includes(part.slice(1).toLocaleLowerCase()) ? (
          <span key={i} className={i % 2 ? "text-brand-link" : undefined}>
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </p>
  );
}

/** Which of several people a name is: asked on the card, and not guessed. */
function WhichPerson({
  person,
  profiles,
  onPick,
}: {
  person: PostPerson;
  profiles: Profiles;
  onPick: (who: PersonChoice | null) => void;
}) {
  const group = useId();
  const row =
    "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-border bg-background px-2.5 py-1.5 text-sm focus-within:ring-2 focus-within:ring-brand-primary/40";
  return (
    <fieldset
      className="border-t border-border bg-slate-50 px-3.5 py-3 dark:bg-slate-900/60"
      data-testid="assistant-post-which"
    >
      <legend className="float-left mb-2 w-full text-sm font-medium text-slate-900 dark:text-slate-100">
        Which {person.name} do you mean?
      </legend>
      <div className="clear-both space-y-1.5">
        {person.choices.map((who) => (
          <label key={who.pubkey} className={cn(row, person.pubkey === who.pubkey && "border-brand-primary")}>
            <input
              type="radio"
              name={group}
              className="h-4 w-4 shrink-0 accent-brand-primary"
              checked={person.pubkey === who.pubkey}
              onChange={() => onPick(who)}
            />
            <Avatar className="h-7 w-7 rounded-full">
              {profiles.get(who.pubkey)?.picture ? (
                <AvatarImage src={profiles.get(who.pubkey)!.picture} alt="" className="object-cover" />
              ) : null}
              <AvatarFallback className="overflow-hidden rounded-full">
                <DefaultAvatarImg />
              </AvatarFallback>
            </Avatar>
            <span className="min-w-0">
              <span className="block truncate font-medium">{who.name}</span>
              {who.why && <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{who.why}</span>}
            </span>
          </label>
        ))}
        <label className={row}>
          <input
            type="radio"
            name={group}
            className="h-4 w-4 shrink-0 accent-brand-primary"
            checked={false}
            onChange={() => onPick(null)}
          />
          None of them, just write the name
        </label>
      </div>
    </fieldset>
  );
}

/** Where it goes, in a line; the rest of it at a press. */
function Goes({ post, as }: { post: PostWords; as: PostKind }) {
  const [more, setMore] = useState(false);
  const tagged = (post.answers ?? post.quotes)?.author;
  return (
    <div data-testid="assistant-post-goes">
      <button
        type="button"
        onClick={() => setMore((was) => !was)}
        aria-expanded={more}
        className="flex min-h-8 w-full items-center gap-1.5 text-left text-xs text-slate-600 dark:text-slate-300"
      >
        <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">Public, under your name{tagged ? `. ${tagged} is tagged.` : ""}</span>
        <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 transition-transform", more && "rotate-180")} aria-hidden />
      </button>
      {more && (
        <p className="pb-1 text-xs text-slate-500 dark:text-slate-400">
          This {post.then ? "thread" : as} goes to your relays, and to the relays of anyone it replies to or mentions.
          Anyone can read it. You sign it with your own key.
          {post.then && " Its posts go out in order, and your signer may ask you once for each."}
        </p>
      )}
    </div>
  );
}

/** What is left of a thread, asked for. */
function More({ count, onShow }: { count: number; onShow: () => void }) {
  return (
    <button
      type="button"
      onClick={onShow}
      className="ml-[2.625rem] flex min-h-9 items-center text-sm font-medium text-brand-link hover:underline"
    >
      Show {count} more
    </button>
  );
}

function Out({
  event,
  thread,
  profiles,
  deleted,
  working,
  onDelete,
  onOpen,
}: {
  event: NostrEvent;
  /** All of it, where it is a thread. */
  thread: NostrEvent[];
  profiles: Profiles;
  deleted: boolean;
  working: boolean;
  onDelete: () => void;
  onOpen: (e: MouseEvent) => void;
}) {
  const [asked, setAsked] = useState(false);
  const [all, setAll] = useState(false);
  const shown = all ? thread : thread.slice(0, SHOWN);
  const made = event.kind === POLL_KIND ? "poll" : event.kind === 31922 || event.kind === 31923 ? "event" : null;
  const as: PostKind | "event" | "poll" =
    made ??
    (event.kind === 1111
      ? "comment"
      : event.tags.some((t) => t[0] === "q")
        ? "quote"
        : event.tags.some((t) => t[0] === "e")
          ? "reply"
          : "post");
  if (deleted)
    return (
      <Card className="p-3 text-sm text-slate-600 dark:text-slate-300" data-testid="assistant-post-deleted">
        Relays were asked to delete your {thread.length > 1 ? "thread" : as}. Copies may remain on relays that
        don&apos;t follow the request.
      </Card>
    );
  return (
    <Card
      className="overflow-hidden rounded-2xl border-emerald-300 dark:border-emerald-800"
      data-testid="assistant-post-published"
    >
      <p className="flex items-center gap-1.5 px-3.5 pt-3 text-xs font-semibold text-slate-600 dark:text-slate-300">
        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
        {thread.length > 1 ? `Thread of ${thread.length}` : made ? MADE[made] : NAMES[as as PostKind]}, published
      </p>
      <div className="px-3.5 py-3">
        {made && <PublishedMade event={event} />}
        {(made ? [] : shown).map((one, i) => (
          <Said
            key={one.id}
            pubkey={one.pubkey}
            name={nameOf(one.pubkey, profiles)}
            profiles={profiles}
            leads={i < shown.length - 1}
          >
            <NoteContent content={one.content} compact profiles={profiles} tags={one.tags} />
          </Said>
        ))}
        {thread.length > shown.length && <More count={thread.length - shown.length} onShow={() => setAll(true)} />}
      </div>
      <div className="border-t border-border px-3.5 py-2.5">
        {asked && (
          <p className="pb-2 text-xs text-slate-600 dark:text-slate-300">
            {thread.length > 1 ? `Delete all ${thread.length} posts?` : "Delete it?"} Relays are asked to remove{" "}
            {thread.length > 1 ? "them" : "it"}. Most do, but copies may remain.
          </p>
        )}
        <div className="flex items-center gap-2">
          {asked ? (
            <>
              <Button
                size="sm"
                variant="destructive"
                onClick={onDelete}
                disabled={working}
                data-testid="assistant-post-delete-sure"
              >
                {working ? <Loader2 className="animate-spin" /> : <Trash2 />}{" "}
                {thread.length > 1 ? "Delete them" : "Delete it"}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setAsked(false)} disabled={working}>
                {thread.length > 1 ? "Keep them" : "Keep it"}
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" variant="outline" asChild>
                <Link href={eventPath(event)} onClick={onOpen}>
                  See it
                </Link>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="ml-auto text-slate-600 dark:text-slate-300"
                onClick={() => setAsked(true)}
                data-testid="assistant-post-delete"
              >
                <Trash2 /> Delete
              </Button>
            </>
          )}
        </div>
      </div>
    </Card>
  );
}

/** A drafted post, or a thread of them: as it will look, changed by hand at Edit, and Publish. Published, what went out, with Delete. */
export function PostCard({
  me,
  post,
  published,
  thread,
  deleted,
  publishing,
  created,
  onCreate,
  onPublish,
  onDiscard,
  onChange,
  onDelete,
  onOpen,
}: {
  me: string;
  /** The draft, while it waits. */
  post: HeldPost | undefined;
  /** What was published from it, once it was. */
  published: NostrEvent | undefined;
  /** Every post of it, where it was a thread. */
  thread?: NostrEvent[];
  /** Relays were asked to delete what was published. */
  deleted: boolean;
  /** What is being signed in the conversation, by its key. */
  publishing: string | null;
  /** The draft on the Create page it was moved to. */
  created?: string;
  /** Moves it there: none, where there is no Create page. */
  onCreate?: () => void;
  onPublish: () => void;
  onDiscard: () => void;
  onChange: (change: Partial<HeldPost>) => void;
  onDelete: () => void;
  /** The published post's own page was opened. */
  onOpen: (e: MouseEvent) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [all, setAll] = useState(false);
  const on = post?.answers ?? post?.quotes;
  const profiles = useLiveProfiles([
    ...new Set([
      me,
      ...(on ? [on.event.pubkey] : []),
      ...(post?.people ?? []).flatMap((p) => p.choices.map((c) => c.pubkey)),
      ...(thread ?? (published ? [published] : []))
        .flatMap((e) => e.tags)
        .filter((t) => t[0] === "p" && t[1])
        .map((t) => t[1]),
    ]),
  ]);
  if (published)
    return (
      <Out
        event={published}
        thread={thread ?? [published]}
        profiles={profiles}
        deleted={deleted}
        working={publishing !== null}
        onDelete={onDelete}
        onOpen={onOpen}
      />
    );
  if (!post && created)
    return (
      <Card className="flex items-center justify-between gap-3 px-3.5 py-2" data-testid="assistant-post-moved">
        <p className="text-sm text-slate-600 dark:text-slate-300">Moved to Create</p>
        <Link
          href={`/create/${encodeURIComponent(created)}`}
          onClick={onOpen}
          className="flex min-h-9 items-center text-sm font-medium text-brand-link hover:underline"
        >
          Keep writing
        </Link>
      </Card>
    );
  // Thrown away: nothing is left of it to show.
  if (!post) return null;
  if (isMade(post))
    return (
      <MadeCard
        draft={post}
        publishing={publishing}
        onPublish={onPublish}
        onDiscard={onDiscard}
        onChange={onChange}
        onCreate={onCreate}
      />
    );
  const as = postKindOf(post);
  const texts = textsOf(post);
  const people = (post.people ?? []).filter((p) => texts.some((text) => nameInText(p.name).test(text)));
  const going = publishing === post.key;
  const out = post.sent?.out.length ?? 0;
  const long = texts.length > 1 || out > 0;
  // What is out, or signed and perhaps out, is past changing.
  const fixed = out + (post.sent?.signed ? 1 : 0);
  const say = (now: string[]) => {
    const [text = "", ...then] = now;
    onChange({ text, then: then.length ? then : undefined });
  };
  const typing = editing && !going;
  const shown = typing || all ? texts : texts.slice(0, SHOWN);
  const pick = (name: string, who: PersonChoice | null) =>
    onChange({
      people: post.people?.map((p) =>
        p.name !== name
          ? p
          : who
            ? { ...p, pubkey: who.pubkey, called: who.name }
            : { name, pubkey: null, choices: [] },
      ),
    });
  // A name that was the reader's to say is said by their pick; the rest are said here.
  const taken = people.filter((p) => !p.choices.length && p.called?.toLocaleLowerCase() !== p.name.toLocaleLowerCase());
  const quoted = post.quotes && (
    <div className="mt-2 rounded-xl border border-border p-2.5">
      <On on={post.quotes} profiles={profiles} />
    </div>
  );
  const mine = shown.map((text, i) => (
    <Said
      key={i}
      pubkey={me}
      name={nameOf(me, profiles)}
      profiles={profiles}
      leads={i < shown.length - 1 || (typing && i < texts.length - 1)}
    >
      {typing && i >= fixed ? (
        <div className="relative mt-1">
          <Textarea
            value={text}
            onChange={(e) => say(texts.map((was, at) => (at === i ? e.target.value : was)))}
            rows={Math.min(
              12,
              Math.max(long ? 2 : 3, text.split("\n").length + 1, Math.ceil(text.length / (long ? 28 : 42))),
            )}
            aria-label={long ? `Post ${i + 1}` : `The ${as}'s text`}
            className={cn("max-h-80 [field-sizing:content]", long && "pr-11")}
            data-testid="assistant-post-text"
          />
          {long && (
            <button
              type="button"
              onClick={() => say(texts.filter((_, at) => at !== i))}
              aria-label={`Take out post ${i + 1}`}
              title="Take it out"
              className="absolute right-0.5 top-0.5 flex h-10 w-10 items-center justify-center rounded-full text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>
      ) : (
        <Words text={text} people={post.people} />
      )}
      {i === 0 && quoted}
      {i < fixed && (
        <p className="mt-1 flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
          {i < out ? (
            <>
              <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden /> Published
            </>
          ) : (
            !going && "Signed. No relay has confirmed it yet."
          )}
        </p>
      )}
    </Said>
  ));
  return (
    <Card className="overflow-hidden rounded-2xl" data-draft={post.key} data-testid="assistant-post-draft">
      <p className="px-3.5 pt-3 text-xs font-semibold text-slate-600 dark:text-slate-300">
        {!long
          ? `${NAMES[as]}, not published yet`
          : out
            ? `Thread, ${out} of ${texts.length} published`
            : `Thread of ${texts.length}, not published yet`}
      </p>
      <div className="px-3.5 py-3">
        {post.answers && <On on={post.answers} profiles={profiles} leads />}
        {mine}
        {texts.length > shown.length && <More count={texts.length - shown.length} onShow={() => setAll(true)} />}
        {typing && FEATURES.chatThreads && as !== "comment" && texts.length < THREAD_MOST && (
          <button
            type="button"
            onClick={() => say([...texts, ""])}
            className="ml-[2.625rem] mt-1 flex min-h-9 items-center gap-1 text-sm font-medium text-brand-link hover:underline"
          >
            <Plus className="h-4 w-4" aria-hidden /> Add a post
          </button>
        )}
        {taken.length > 0 && (
          <ul
            className="mt-2 space-y-0.5 pl-[2.625rem] text-xs text-slate-500 dark:text-slate-400"
            data-testid="assistant-post-names"
          >
            {taken.map((p) => (
              <li key={p.name}>
                @{p.name} is {p.pubkey ? (p.called ?? "tagged") : "plain text: nobody is tagged"}
              </li>
            ))}
          </ul>
        )}
      </div>
      {people
        .filter((p) => p.choices.length > 0)
        .map((p) => (
          <WhichPerson key={p.name} person={p} profiles={profiles} onPick={(who) => pick(p.name, who)} />
        ))}
      <div className="border-t border-border px-3.5 py-2.5">
        <Voiced by={post} />
        <Goes post={post} as={as} />
        {onCreate && as === "post" && (
          <button
            type="button"
            onClick={onCreate}
            disabled={publishing !== null}
            className="flex min-h-8 items-center gap-1.5 text-xs font-medium text-brand-link hover:underline disabled:opacity-50"
          >
            <PenLine className="h-3.5 w-3.5" aria-hidden /> Open in Create
          </button>
        )}
        <div className="mt-1.5 flex items-center gap-2">
          <Button
            size="sm"
            onClick={onPublish}
            disabled={texts.some((text) => !text.trim()) || publishing !== null || unpicked(post).length > 0}
            data-testid="assistant-post-publish"
          >
            {going ? (
              <>
                <Loader2 className="animate-spin" /> Publishing
                {long ? ` ${Math.min(out + 1, texts.length)} of ${texts.length}…` : "…"}
              </>
            ) : post.sent ? (
              "Continue"
            ) : long ? (
              `Publish all ${texts.length}`
            ) : (
              "Publish"
            )}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              const said = texts.filter((text) => text.trim());
              // One left empty is let go of, and not a post to publish.
              if (editing && said.length && said.length < texts.length) say(said);
              setEditing(!editing);
            }}
            disabled={going}
            data-testid="assistant-post-edit"
          >
            {editing ? "Done" : "Edit"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto text-slate-600 dark:text-slate-300"
            onClick={onDiscard}
            disabled={publishing !== null}
            data-testid="assistant-post-discard"
          >
            {out ? "Stop here" : "Discard"}
          </Button>
        </div>
      </div>
    </Card>
  );
}
