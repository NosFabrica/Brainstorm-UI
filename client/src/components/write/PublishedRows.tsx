/** What the person has published, the newest first: each opens on its own page, and an article can be changed. */
import { useMemo, useState } from "react";
import { PenLine, Send } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import { Link, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { KIND_ICONS, Row, rowMain, RowWords, shortDate } from "@/components/write/DraftRows";
import { FEATURES } from "@/config/featureFlags";
import { toast } from "@/hooks/use-toast";
import { useRecentByKinds } from "@/hooks/useRecentByKinds";
import { beginEditing } from "@/lib/articles/beginEditing";
import { isMarkdown } from "@/lib/articles/looksMarkdown";
import { ARTICLE_KIND } from "@/lib/articles/template";
import { looksLikeHtml } from "@/lib/htmlText";
import { DAY_EVENT_KIND, TIMED_EVENT_KIND } from "@/lib/making";
import { POLL_KIND } from "@/lib/polls";
import { POST_KIND } from "@/lib/postSync";
import { PICTURE_KIND, SHORT_VIDEO_KIND, VIDEO_KIND } from "@/lib/postTemplate";
import { eventPath, profilePath } from "@/lib/shareId";

/** Asked apart, so many posts don't crowd out an article. */
const POSTS_READ = 100;
const ARTICLES_READ = 50;
const SHOWN = 20;
/** Photo sets and videos. */
const MEDIA_KINDS = [PICTURE_KIND, VIDEO_KIND, SHORT_VIDEO_KIND];
const MADE_KINDS = [TIMED_EVENT_KIND, DAY_EVENT_KIND, POLL_KIND];
const KINDS: Record<number, "post" | "article" | "photos" | "video" | "event" | "poll"> = {
  [POST_KIND]: "post",
  [ARTICLE_KIND]: "article",
  [PICTURE_KIND]: "photos",
  [VIDEO_KIND]: "video",
  [SHORT_VIDEO_KIND]: "video",
  [TIMED_EVENT_KIND]: "event",
  [DAY_EVENT_KIND]: "event",
  [POLL_KIND]: "poll",
};
const NAMES = {
  article: "Article",
  photos: "Photos",
  post: "Post",
  video: "Video",
  event: "Event",
  poll: "Poll",
};

const titleOf = (event: NostrEvent) => event.tags.find((t) => t[0] === "title")?.[1]?.trim();
const isAnswer = (event: NostrEvent) => event.tags.some((t) => t[0] === "e" && t[3] !== "mention");

export function PublishedRows({ me }: { me: string }) {
  const [, navigate] = useLocation();
  const [shown, setShown] = useState(SHOWN);
  const posts = useRecentByKinds(me, [POST_KIND], POSTS_READ);
  const articles = useRecentByKinds(me, [ARTICLE_KIND], ARTICLES_READ);
  const media = useRecentByKinds(FEATURES.photos ? me : null, MEDIA_KINDS, ARTICLES_READ);
  const makes = FEATURES.chatEvents || FEATURES.chatPolls;
  const made = useRecentByKinds(makes ? me : null, MADE_KINDS, ARTICLES_READ);
  const all = useMemo(
    () =>
      [...posts.events.filter((e) => !isAnswer(e)), ...articles.events, ...media.events, ...made.events].sort(
        (a, b) => b.created_at - a.created_at,
      ),
    [posts.events, articles.events, media.events, made.events],
  );
  const looking =
    !posts.settled || !articles.settled || (FEATURES.photos && !media.settled) || (makes && !made.settled);
  if (!all.length)
    return looking ? (
      <p role="status" className="py-10 text-center text-sm text-slate-600 dark:text-slate-300">
        Looking for what you've published…
      </p>
    ) : (
      <EmptyState
        icon={Send}
        title="Nothing published yet"
        description="Whatever you publish shows here, from any Nostr app."
      />
    );
  const edit = (event: NostrEvent) => {
    const id = beginEditing(me, event, !looksLikeHtml(event.content) && !isMarkdown(event.content));
    if (id) navigate(`/create/${encodeURIComponent(id)}`);
    else toast({ title: "This browser's storage is full, so it can't keep your changes.", variant: "destructive" });
  };
  return (
    <>
      <ul className="space-y-3">
        {all.slice(0, shown).map((event) => {
          const kind = KINDS[event.kind];
          const article = kind === "article";
          const said = event.content.trim().split("\n")[0];
          const name =
            kind === "post" || kind === "poll"
              ? said || NAMES[kind]
              : titleOf(event) || (!article && said) || "Untitled";
          return (
            <Row
              key={event.id}
              action={
                article && (
                  <Button variant="ghost" size="icon" aria-label={`Edit ${name}`} onClick={() => edit(event)}>
                    <PenLine className="h-4 w-4" aria-hidden />
                  </Button>
                )
              }
            >
              <Link href={eventPath(event)} className={rowMain}>
                <RowWords
                  Icon={KIND_ICONS[kind]}
                  name={name}
                  about={`${NAMES[kind]} · ${shortDate(event.created_at * 1000)}`}
                />
              </Link>
            </Row>
          );
        })}
      </ul>
      <div className="mt-4 flex justify-center">
        {all.length > shown ? (
          <Button variant="outline" onClick={() => setShown((n) => n + SHOWN)}>
            Show more
          </Button>
        ) : (
          <Button variant="ghost" asChild>
            <Link href={profilePath(me)}>See your profile</Link>
          </Button>
        )}
      </div>
    </>
  );
}
