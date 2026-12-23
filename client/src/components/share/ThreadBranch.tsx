import { memo, useState } from "react";
import { EventMenu } from "@/components/share/eventPage/EventMenu";
import { useAssistant } from "@/hooks/useAssistant";
import { eventShortLink, useMintShortLink } from "@/hooks/useShortLink";
import { AnswerIcons, AnswerPlace } from "@/components/share/answer/Answer";
import { CommentReplies } from "@/components/share/CommentReplies";
import { EmbeddedNoteCard } from "@/components/share/EmbeddedNoteCard";
import { nameOf } from "@/lib/displayName";
import type { MinimalEvent } from "@/lib/noteRefs";
import { eventPath, neventFor, nostrUriForEvent } from "@/lib/shareId";
import { eventsIn, indentUnder, type ThreadNode } from "@/lib/threadTree";

type ProfileLite = { name?: string; display_name?: string; picture?: string; nip05?: string };

/** Replies shown at one indent before the rest are asked for. */
const SHOWN = 3;

/** What every comment of one thread is drawn with. */
export interface ThreadLook {
  profiles: Map<string, ProfileLite>;
  scoreOf: (pubkey: string) => number | null | undefined;
  relayHints: string[];
  /** How many times replies go further in before the rest are read on a page of their own. */
  deepest: number;
  /** Comments the reader is answering or has just answered: never left behind "Show more". */
  kept: ReadonlySet<string>;
}

/** A comment and what answers it, further in only where the conversation branches (lib/threadTree's `indentUnder`). */
export function ThreadBranch({ node, look, on = null }: { node: ThreadNode; look: ThreadLook; on?: string | null }) {
  return (
    <div>
      <Comment node={node} look={look} on={on} />
      <Under node={node} look={look} depth={1} />
    </div>
  );
}

function Comment({ node, look, on = null }: { node: ThreadNode; look: ThreadLook; on?: string | null }) {
  const { event } = node;
  if (node.hidden)
    return (
      <p
        className="mt-2 rounded-xl border border-dashed border-slate-200 px-3 py-2 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400"
        data-testid="thread-comment-hidden"
      >
        Hidden by your filter
      </p>
    );
  return (
    <CommentRow
      reply={event}
      on={on}
      author={look.profiles.get(event.pubkey)}
      profiles={look.profiles}
      href={eventPath(event, look.relayHints)}
      score={look.scoreOf(event.pubkey)}
      lost={!!node.lost}
    />
  );
}

/** The replies to a comment, beside a line that folds them away. */
function Under({ node, look, depth }: { node: ThreadNode; look: ThreadLook; depth: number }) {
  /** Null until the reader folds or opens it: from then on, focus follows to the button that undoes it. */
  const [folded, setFolded] = useState<boolean | null>(null);
  const [all, setAll] = useState(false);
  if (!node.replies.length) return null;
  const to = node.hidden ? "a hidden comment" : nameOf(node.event.pubkey, look.profiles);
  const tooDeep = depth > look.deepest;
  if (tooDeep || folded) {
    const way = tooDeep ? { href: eventPath(node.event, look.relayHints) } : { onOpen: () => setFolded(false) };
    return <CommentReplies replies={eventsIn(node.replies)} to={to} profiles={look.profiles} {...way} />;
  }
  const { items, chain } = indentUnder(node);
  // A button for one more would take the room the one does.
  const shown = all || items.length <= SHOWN + 1 ? items : items.slice(0, SHOWN);
  // A chain's comments hold one another, so the first one left out has the rest.
  const rest = shown === items ? [] : chain ? [items[SHOWN]] : items.slice(SHOWN);
  const left = eventsIn(rest);
  if (left.some((e) => look.kept.has(e.id))) setAll(true);
  const more = left.length;
  return (
    <div className="flex" data-testid="thread-replies">
      <button
        type="button"
        autoFocus={folded === false}
        onClick={() => setFolded(true)}
        aria-expanded
        aria-label={`Hide replies to ${to}`}
        title="Hide replies"
        className="group mt-2 flex w-5 shrink-0 justify-center rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40 sm:w-7"
        data-testid="thread-fold"
      >
        <span
          aria-hidden
          className="w-0.5 rounded-full bg-slate-200 transition-colors group-hover:bg-brand-primary/60 dark:bg-slate-700"
        />
      </button>
      <div className="min-w-0 flex-1">
        {shown.map((item, i) => (
          <div key={item.event.id}>
            {/* Joined to the one it answers: without it they would read as replies side by side. */}
            {chain && i > 0 && (
              <span
                aria-hidden
                className="-mb-2 ml-[26px] block h-2 w-0 border-l-2 border-slate-200 dark:border-slate-700"
                data-testid="thread-joined"
              />
            )}
            <Comment node={item} look={look} />
            {(!chain || i === items.length - 1) && <Under node={item} look={look} depth={depth + 1} />}
          </div>
        ))}
        {rest.length > 0 && (
          <button
            type="button"
            onClick={() => setAll(true)}
            className="mt-1 h-9 rounded-full px-3 text-xs font-semibold text-brand-link hover:bg-brand-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40"
            data-testid="thread-more"
          >
            Show {more} more {more === 1 ? "reply" : "replies"}
          </button>
        )}
      </div>
    </div>
  );
}

/** A comment's ⋯: there for whoever has a chat to ask about it. The same rows as on the comment's own page. */
function CommentMenu({ reply, author, href }: { reply: MinimalEvent; author: string; href: string }) {
  const nevent = neventFor(reply.id, [], reply.pubkey);
  const mint = useMintShortLink(eventShortLink(reply, { relays: [] }));
  const { origin } = window.location;
  return (
    <EventMenu
      note={reply}
      author={author}
      id={reply.id}
      nevent={nevent}
      naddr={null}
      uri={nostrUriForEvent(reply.id, [], reply.pubkey)}
      shareUrl={`${origin}${href}`}
      mint={mint}
      origin={false}
    />
  );
}

/**
 * One comment. Memoised, and handed its own score as a value: each batch of
 * scores (setScoreVersion) re-renders the thread, and only the rows whose
 * commenter was just scored draw again.
 *
 * Skipped while offscreen (`content-visibility: auto`), a thread can hold a
 * few hundred: nothing in a row measures its layout or the scroll, and the
 * remembered size (`auto`) keeps the scrollbar from jumping once a row has
 * been seen.
 */
const CommentRow = memo(function CommentRow({
  reply,
  on,
  author,
  profiles,
  href,
  score,
  lost,
}: {
  reply: MinimalEvent;
  on: string | null;
  author: ProfileLite | undefined;
  profiles: Map<string, ProfileLite>;
  href: string;
  score: number | null | undefined;
  /** It answers a comment that couldn't be found. */
  lost: boolean;
}) {
  const name = nameOf(reply.pubkey, profiles);
  const assistant = !!useAssistant();
  const icons = <AnswerIcons event={reply} author={name} />;
  return (
    <>
      <div className="[contain-intrinsic-size:auto_180px] [content-visibility:auto]" data-testid="thread-comment">
        {on && (
          <p className="mb-1 text-xs text-slate-500 dark:text-slate-400" data-testid="thread-comment-on">
            on <span className="font-semibold text-slate-700 dark:text-slate-200">{on}</span>
          </p>
        )}
        {lost && (
          <p className="mb-1 text-xs text-slate-500 dark:text-slate-400" data-testid="thread-comment-lost">
            Replying to a comment that couldn&apos;t be loaded
          </p>
        )}
        <EmbeddedNoteCard
          event={reply}
          author={author}
          profiles={profiles}
          href={href}
          trustScore01={score}
          footer={
            assistant ? (
              <div className="flex items-end justify-between gap-2" data-noopen="">
                {icons}
                <CommentMenu reply={reply} author={name} href={href} />
              </div>
            ) : (
              icons
            )
          }
        />
      </div>
      {/* Beside the row, not in it: a row is skipped while it's offscreen, and what is being written in it isn't. */}
      <AnswerPlace event={reply} author={name} />
    </>
  );
});
