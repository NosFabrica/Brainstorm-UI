/**
 * What the Brainstorm Assistant's chat shows of a post it drafted, and of the
 * feed it read (lib/assistant `draft_post`, `read_feed`). A post is the person's
 * to read over, change, and publish under their own name; nothing is published
 * until they press Publish.
 */
import { useMemo, useState, type MouseEvent } from "react";
import { Link } from "wouter";
import type { NostrEvent } from "nostr-tools";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { ShareNoteCard } from "@/components/share/ShareNoteCard";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { eventPath } from "@/lib/shareId";
import type { HeldPost } from "@/components/items/assistant/conversationStore";

const NO_EVENTS = new Map<string, NostrEvent>();

/** A drafted post: its text, which can be changed by hand, and Publish. Published, a line that says so. */
export function PostCard({
  post,
  published,
  publishing,
  onPublish,
  onDiscard,
  onEdit,
  onOpen,
}: {
  /** The draft, while it waits. */
  post: HeldPost | undefined;
  /** What was published from it, once it was. */
  published: NostrEvent | undefined;
  publishing: string | null;
  onPublish: () => void;
  onDiscard: () => void;
  onEdit: (text: string) => void;
  /** The published post's own page was opened. */
  onOpen: (e: MouseEvent) => void;
}) {
  const [editing, setEditing] = useState(false);
  if (published)
    return (
      <Card className="space-y-1 p-3" data-testid="assistant-post-published">
        <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">Posted</p>
        <p className="whitespace-pre-wrap break-words text-sm text-slate-800 dark:text-slate-100">
          {published.content}
        </p>
        <Link href={eventPath(published)} onClick={onOpen} className="text-xs text-brand-link hover:underline">
          See your post
        </Link>
      </Card>
    );
  // Thrown away: nothing is left of it to show.
  if (!post) return null;
  const empty = !post.text.trim();
  return (
    <Card className="space-y-2 p-3" data-testid="assistant-post-draft">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-[11px] text-slate-400 dark:text-slate-500">
        <p className="font-medium uppercase tracking-wide">A post</p>
        <p>Public, under your name</p>
      </div>
      {editing ? (
        <Textarea
          value={post.text}
          onChange={(e) => onEdit(e.target.value)}
          rows={Math.min(10, Math.max(3, post.text.split("\n").length + 1))}
          aria-label="The post's text"
          data-testid="assistant-post-text"
        />
      ) : (
        <p
          className="whitespace-pre-wrap break-words text-sm text-slate-800 dark:text-slate-100"
          data-testid="assistant-post-says"
        >
          {post.text}
        </p>
      )}
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          onClick={onPublish}
          disabled={empty || publishing !== null}
          data-testid="assistant-post-publish"
        >
          {publishing === post.key ? (
            <>
              <Loader2 className="mr-1 h-4 w-4 animate-spin" /> Publishing…
            </>
          ) : (
            "Publish"
          )}
        </Button>
        <Button size="sm" variant="outline" onClick={() => setEditing((was) => !was)} data-testid="assistant-post-edit">
          {editing ? "Done" : "Edit"}
        </Button>
        <button
          type="button"
          onClick={onDiscard}
          disabled={publishing !== null}
          className="ml-auto text-xs text-slate-500 hover:text-slate-900 hover:underline disabled:opacity-50 dark:text-slate-400 dark:hover:text-slate-100"
          data-testid="assistant-post-discard"
        >
          Discard
        </button>
      </div>
    </Card>
  );
}

/** The feed as a turn read it, a card a post, each opening the post's own page. */
export function FeedCards({ notes, onOpen }: { notes: NostrEvent[]; onOpen: (e: MouseEvent) => void }) {
  const authors = useMemo(() => [...new Set(notes.map((n) => n.pubkey))], [notes]);
  const profiles = useLiveProfiles(authors);
  if (!notes.length) return null;
  return (
    <div
      className="space-y-2"
      // A card opens its post's page (ShareNoteCard `openOnCardClick`), and stops the click there:
      // heard on its way down, so the drawer steps aside for the page. Not for what opens nothing.
      onClickCapture={(e) => {
        if (!(e.target as HTMLElement).closest("button, video, [data-noopen]")) onOpen(e);
      }}
      data-testid="assistant-feed"
    >
      {notes.map((note) => (
        <Card key={note.id} className="p-2" data-testid="assistant-feed-note">
          <ShareNoteCard event={note} profiles={profiles} eventsById={NO_EVENTS} href={eventPath(note)} showAuthor />
        </Card>
      ))}
    </div>
  );
}
