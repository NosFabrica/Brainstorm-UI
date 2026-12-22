/**
 * What the Brainstorm Assistant's chat shows of a post it drafted (lib/assistant/posts
 * `draft_post`): a post, a reply, a comment or a quote, as it will look, with what it is for beside
 * it and where it goes under it. It is the person's to read over, change, and publish under their
 * own name; nothing is published until they press Publish.
 */
import { useId, useState, type MouseEvent, type ReactNode } from "react";
import { Link } from "wouter";
import type { NostrEvent } from "nostr-tools";
import { Check, ChevronDown, Globe, Loader2, Trash2 } from "lucide-react";
import type { HeldPost } from "@/components/items/assistant/conversationStore";
import { DefaultAvatarImg } from "@/components/share/DefaultAvatarImg";
import { NoteContent } from "@/components/share/NoteContent";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { nameOf } from "@/lib/displayName";
import { kindLabel } from "@/lib/kindLabel";
import {
  nameInText,
  postKindOf,
  unpicked,
  type PersonChoice,
  type PostKind,
  type PostOn,
  type PostPerson,
  type PostWords,
} from "@/lib/postTemplate";
import { eventPath } from "@/lib/shareId";
import { relativeTime } from "@/lib/relativeTime";
import { cn } from "@/lib/utils";

const NAMES: Record<PostKind, string> = { post: "Post", reply: "Reply", comment: "Comment", quote: "Quote" };
type Profiles = ReturnType<typeof useLiveProfiles>;

function Said({
  pubkey,
  name,
  profiles,
  at,
  leads,
  children,
}: {
  pubkey: string;
  name: string;
  profiles: Profiles;
  at?: number;
  /** A line runs from it to what answers it. */
  leads?: boolean;
  children: ReactNode;
}) {
  const picture = profiles.get(pubkey)?.picture;
  return (
    <div className="flex gap-2.5">
      <div className="flex flex-col items-center">
        <Avatar className="h-8 w-8 rounded-full ring-1 ring-slate-200 dark:ring-slate-800">
          {picture ? <AvatarImage src={picture} alt="" className="object-cover" /> : null}
          <AvatarFallback className="overflow-hidden rounded-full">
            <DefaultAvatarImg />
          </AvatarFallback>
        </Avatar>
        {leads && <span aria-hidden className="mt-1 w-px flex-1 bg-slate-200 dark:bg-slate-700" />}
      </div>
      <div className={cn("min-w-0 flex-1", leads && "pb-3")}>
        <p className="flex items-baseline gap-1.5 text-sm">
          <span className="truncate font-semibold text-slate-900 dark:text-slate-100">{name}</span>
          {at !== undefined && (
            <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">{relativeTime(at)}</span>
          )}
        </p>
        {children}
      </div>
    </div>
  );
}

/** What it answers or quotes, as much of it as says which: its words, or its title where it has one. */
function On({ on, profiles, leads }: { on: PostOn; profiles: Profiles; leads?: boolean }) {
  const { event, author } = on;
  const title = event.tags.find((t) => (t[0] === "title" || t[0] === "name") && t[1]?.trim())?.[1];
  const worded = event.kind === 1 || event.kind === 1111;
  return (
    <div data-testid="assistant-post-on">
      <Said pubkey={event.pubkey} name={author} profiles={profiles} at={event.created_at} leads={leads}>
        {worded ? (
          <div className="line-clamp-4 text-sm text-slate-600 dark:text-slate-300">
            <NoteContent content={event.content} compact profiles={profiles} tags={event.tags} />
          </div>
        ) : (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {title ? <span className="font-medium text-slate-800 dark:text-slate-100">{title}</span> : null}
            {title && " · "}
            {kindLabel(event)}
          </p>
        )}
      </Said>
    </div>
  );
}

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
  const told = (post.answers ?? post.quotes)?.author;
  return (
    <div data-testid="assistant-post-goes">
      <button
        type="button"
        onClick={() => setMore((was) => !was)}
        aria-expanded={more}
        className="flex min-h-8 w-full items-center gap-1.5 text-left text-xs text-slate-600 dark:text-slate-300"
      >
        <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">Public, under your name{told ? `. ${told} is told.` : ""}</span>
        <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 transition-transform", more && "rotate-180")} aria-hidden />
      </button>
      {more && (
        <p className="pb-1 text-xs text-slate-500 dark:text-slate-400">
          This {as} goes to the relays you write to, and to those where anyone it answers or names reads. Anyone can
          read it. You sign it with your own key.
        </p>
      )}
    </div>
  );
}

function Out({
  event,
  profiles,
  deleted,
  working,
  onDelete,
  onOpen,
}: {
  event: NostrEvent;
  profiles: Profiles;
  deleted: boolean;
  working: boolean;
  onDelete: () => void;
  onOpen: (e: MouseEvent) => void;
}) {
  const [asked, setAsked] = useState(false);
  const as: PostKind =
    event.kind === 1111
      ? "comment"
      : event.tags.some((t) => t[0] === "q")
        ? "quote"
        : event.tags.some((t) => t[0] === "e")
          ? "reply"
          : "post";
  if (deleted)
    return (
      <Card className="p-3 text-sm text-slate-600 dark:text-slate-300" data-testid="assistant-post-deleted">
        Relays were asked to delete your {as}. Copies may remain on relays that don&apos;t follow the request.
      </Card>
    );
  return (
    <Card
      className="overflow-hidden rounded-2xl border-emerald-300 dark:border-emerald-800"
      data-testid="assistant-post-published"
    >
      <p className="flex items-center gap-1.5 px-3.5 pt-3 text-xs font-semibold text-slate-600 dark:text-slate-300">
        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
        {NAMES[as]}, published
      </p>
      <div className="px-3.5 py-3">
        <Said pubkey={event.pubkey} name={nameOf(event.pubkey, profiles)} profiles={profiles}>
          <NoteContent content={event.content} compact profiles={profiles} tags={event.tags} />
        </Said>
      </div>
      <div className="border-t border-border px-3.5 py-2.5">
        {asked && (
          <p className="pb-2 text-xs text-slate-600 dark:text-slate-300">
            Delete it? Relays are asked to remove it. Most do, but copies may remain.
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
                {working ? <Loader2 className="animate-spin" /> : <Trash2 />} Delete it
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setAsked(false)} disabled={working}>
                Keep it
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

/** A drafted post: as it will look, changed by hand at Edit, and Publish. Published, what went out, with Delete. */
export function PostCard({
  me,
  post,
  published,
  deleted,
  publishing,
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
  /** Relays were asked to delete what was published. */
  deleted: boolean;
  /** What is being signed in the conversation, by its key. */
  publishing: string | null;
  onPublish: () => void;
  onDiscard: () => void;
  onChange: (change: Partial<PostWords>) => void;
  onDelete: () => void;
  /** The published post's own page was opened. */
  onOpen: (e: MouseEvent) => void;
}) {
  const [editing, setEditing] = useState(false);
  const on = post?.answers ?? post?.quotes;
  const profiles = useLiveProfiles([
    ...new Set([
      me,
      ...(on ? [on.event.pubkey] : []),
      ...(post?.people ?? []).flatMap((p) => p.choices.map((c) => c.pubkey)),
      ...(published?.tags ?? []).filter((t) => t[0] === "p" && t[1]).map((t) => t[1]),
    ]),
  ]);
  if (published)
    return (
      <Out
        event={published}
        profiles={profiles}
        deleted={deleted}
        working={publishing !== null}
        onDelete={onDelete}
        onOpen={onOpen}
      />
    );
  // Thrown away: nothing is left of it to show.
  if (!post) return null;
  const as = postKindOf(post);
  const people = (post.people ?? []).filter((p) => nameInText(p.name).test(post.text));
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
  const mine = (
    <Said pubkey={me} name={nameOf(me, profiles)} profiles={profiles}>
      {editing ? (
        <Textarea
          value={post.text}
          onChange={(e) => onChange({ text: e.target.value })}
          rows={Math.min(12, Math.max(3, post.text.split("\n").length + 1, Math.ceil(post.text.length / 42)))}
          aria-label={`The ${as}'s text`}
          className="mt-1"
          data-testid="assistant-post-text"
        />
      ) : (
        <Words text={post.text} people={post.people} />
      )}
      {post.quotes && (
        <div className="mt-2 rounded-xl border border-border p-2.5">
          <On on={post.quotes} profiles={profiles} />
        </div>
      )}
    </Said>
  );
  return (
    <Card className="overflow-hidden rounded-2xl" data-draft={post.key} data-testid="assistant-post-draft">
      <p className="px-3.5 pt-3 text-xs font-semibold text-slate-600 dark:text-slate-300">
        {NAMES[as]}, not published yet
      </p>
      <div className="px-3.5 py-3">
        {post.answers && <On on={post.answers} profiles={profiles} leads />}
        {mine}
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
        <Goes post={post} as={as} />
        <div className="mt-1.5 flex items-center gap-2">
          <Button
            size="sm"
            onClick={onPublish}
            disabled={!post.text.trim() || publishing !== null || unpicked(post).length > 0}
            data-testid="assistant-post-publish"
          >
            {publishing === post.key ? (
              <>
                <Loader2 className="animate-spin" /> Publishing…
              </>
            ) : (
              "Publish"
            )}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setEditing((was) => !was)}
            disabled={publishing === post.key}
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
            Discard
          </Button>
        </div>
      </div>
    </Card>
  );
}
