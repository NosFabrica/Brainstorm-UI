/**
 * The replies under a comment that aren't drawn there: a few of their writers' faces and how many,
 * leading to them. They open in place where the branch was folded, or on the comment's own page
 * where the conversation is too deep to go on here.
 */
import { Link } from "wouter";
import { Face } from "@/components/share/answer/Face";
import { nameOf } from "@/lib/displayName";
import type { MinimalEvent } from "@/lib/noteRefs";

type ProfileLite = { name?: string; display_name?: string; picture?: string };
/** Faces shown, at most. */
const FACES = 3;

export function CommentReplies({
  replies,
  to,
  profiles,
  ...way
}: {
  replies: MinimalEvent[];
  /** Whose comment it is. */
  to: string;
  profiles: Map<string, ProfileLite>;
} & ({ href: string } | { onOpen: () => void })) {
  const count = replies.length;
  const said = `${count} ${count === 1 ? "reply" : "replies"}`;
  const by = [...new Set(replies.map((e) => e.pubkey))];
  const faces = by.slice(0, FACES);
  const names = faces.map((pk) => nameOf(pk, profiles));
  const more = by.length - faces.length;
  const who = more ? `${names.join(", ")} and ${more} more` : names.join(" and ").replace(/ and (?=.* and )/g, ", ");
  const onward = "href" in way;
  const look = {
    "aria-label": `${onward ? "Continue this thread: " : "Show "}${said} to ${to}, from ${who}`,
    title: `From ${who}`,
    className:
      "inline-flex h-9 items-center gap-1.5 rounded-full px-2 text-xs font-semibold text-brand-link hover:bg-brand-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40",
    "data-testid": "comment-replies",
  };
  const inside = (
    <>
      <span className="flex -space-x-1.5" aria-hidden>
        {faces.map((pk) => (
          <span key={pk} data-testid="comment-replies-face">
            <Face
              picture={profiles.get(pk)?.picture}
              className="h-5 w-5 bg-white ring-2 ring-slate-50 dark:bg-slate-900 dark:ring-slate-900"
            />
          </span>
        ))}
      </span>
      {onward ? `Continue this thread · ${said}` : said}
    </>
  );
  return onward ? (
    <Link href={way.href} {...look}>
      {inside}
    </Link>
  ) : (
    <button type="button" autoFocus onClick={way.onOpen} aria-expanded={false} {...look}>
      {inside}
    </button>
  );
}
