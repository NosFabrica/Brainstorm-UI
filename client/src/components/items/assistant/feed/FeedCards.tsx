/**
 * What the Brainstorm Assistant's chat shows of the feed it read (lib/assistant/feed `read_feed`):
 * a card a post, each opening the post's own page; an earlier read, as how many posts it showed.
 */
import { useMemo, type MouseEvent } from "react";
import type { NostrEvent } from "nostr-tools";
import { Card } from "@/components/ui/card";
import { ShareNoteCard } from "@/components/share/ShareNoteCard";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { eventPath } from "@/lib/shareId";
import type { FeedEntry } from "./entries";

const NO_EVENTS = new Map<string, NostrEvent>();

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
        // What a card opens over the chat (a sheet to answer it in) is heard here too, and isn't in it.
        const on = e.target as HTMLElement;
        if (!e.currentTarget.contains(on)) return;
        const pressed = on.closest('a[href^="/"], button, video, [data-noopen]');
        if (!pressed || pressed.matches("a:not([data-noopen])")) onOpen(e);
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

/** A feed entry of the conversation: the posts as they were read, or, read earlier, how many there were. */
export function FeedEntryCard({ entry, onOpen }: { entry: FeedEntry; onOpen: (e: MouseEvent) => void }) {
  if (entry.notes.length) return <FeedCards notes={entry.notes} onOpen={onOpen} />;
  // An earlier read, kept as which posts it showed: the latest are a question away.
  if (!entry.ids?.length) return null;
  return (
    <p className="pl-8 text-xs text-slate-500 dark:text-slate-400" data-testid="assistant-feed-earlier">
      {entry.ids.length === 1 ? "A post" : `${entry.ids.length} posts`} from your feed were shown here.
    </p>
  );
}
