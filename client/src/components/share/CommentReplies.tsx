/**
 * Under a comment somebody answered: a few of their faces and how many replies, leading to them.
 * One nobody answered has nothing here, so the ones with a conversation stand out.
 */
import { Link } from "wouter";
import { Face } from "@/components/share/answer/Face";
import { nameOf } from "@/lib/displayName";

type ProfileLite = { name?: string; display_name?: string; picture?: string };
/** Faces shown, at most. */
export const FACES = 3;

export function CommentReplies({
  count,
  by,
  to,
  href,
  profiles,
}: {
  count: number;
  /** Who answered, the first to first. */
  by: string[];
  /** Whose comment it is. */
  to: string;
  href: string;
  profiles: Map<string, ProfileLite>;
}) {
  const said = `${count} ${count === 1 ? "reply" : "replies"}`;
  const faces = by.slice(0, FACES);
  const names = faces.map((pk) => nameOf(pk, profiles));
  const more = by.length - faces.length;
  const who = more ? `${names.join(", ")} and ${more} more` : names.join(" and ").replace(/ and (?=.* and )/g, ", ");
  return (
    <Link
      href={href}
      aria-label={`${said} to ${to}, from ${who}`}
      title={`From ${who}`}
      className="flex h-9 shrink-0 items-center gap-1.5 rounded-full px-2 text-xs font-semibold text-brand-link hover:bg-brand-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40"
      data-testid="comment-replies"
    >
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
      {said}
    </Link>
  );
}
