/**
 * Inline rendering for short prose that arrives as raw text — release notes,
 * trust reviews: URLs become link chips (GitHub PR/issue URLs compress to #N
 * chips), nostr: mentions become the person, @handles are acknowledged in
 * weight, and light **bold** is honoured. Born in the app page's "What's new";
 * shared so every body of network prose reads the same.
 */
import { MentionChip } from "@/components/share/MentionChip";
import { Favicon, LinkChip } from "@/components/share/LinkPreview";
import { safeHref } from "@/lib/safeHref";

// Bare domains people type without a scheme — "www.relayop.xyz", "relayop.xyz/docs".
// A www. prefix or a common ending qualifies; "e.g." and "etc." do not.
const BARE_DOMAIN =
  "(?:www\\.[a-z0-9-]+(?:\\.[a-z0-9-]+)+|[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.(?:com|org|net|io|xyz|dev|app|social|world|me|co|ai|info|tv|news|fm|to|gg|sh|ws|space|link|page|site|online|uk|de|fr|es|it|nl|ca|au|us|ch|se|no|fi|pt|br|jp))(?:[/?#][^\\s]*)?";
const NOTES_TOKEN_RE = new RegExp(
  `(https?:\\/\\/\\S+|(?<![\\w@/.])${BARE_DOMAIN}(?![\\w.-])|nostr:n(?:pub|profile)1[02-9ac-hj-np-z]+|@[A-Za-z0-9_[\\]./-]+)`,
  "gi",
);
const BARE_DOMAIN_RE = new RegExp(`^${BARE_DOMAIN}$`, "i");
export const GH_REF_RE = /github\.com\/([^/\s]+)\/([^/\s]+)\/(?:pull|issues)\/(\d+)/;
// What prose still hides once URLs and nostr: entities are tokens: domains
// typed without a scheme, and @handles.
// A sentence's full stop may follow either ("…at relayop.xyz."), so only a
// dot that continues into more name ends the match early. A handle starts a
// word — the @ in name@getalby.com is an address.
const PROSE_TOKEN_RE = new RegExp(
  `((?<![\\w@/.])${BARE_DOMAIN}(?![\\w-]|\\.\\w)|(?<![\\w.+-])@[A-Za-z0-9_[\\]./-]*[A-Za-z0-9_\\]])`,
  "gi",
);

export type ProsePart = { type: "text" | "handle"; value: string } | { type: "domain"; value: string; url: string };

/** Bare domains (as https links) and @handles in a run of plain text — the
 *  part of this renderer ReadingText reuses for descriptions. */
export function splitProse(text: string): ProsePart[] {
  return text
    .split(PROSE_TOKEN_RE)
    .filter(Boolean)
    .flatMap((part): ProsePart[] => {
      if (part.startsWith("@")) return [{ type: "handle", value: part }];
      if (BARE_DOMAIN_RE.test(part)) {
        // The sentence's full stop is the sentence's, not the domain's.
        const trimmed = part.replace(/[.,;:!?)]+$/, "");
        const tail = part.slice(trimmed.length);
        const link: ProsePart = { type: "domain", value: trimmed, url: `https://${trimmed}` };
        return tail ? [link, { type: "text", value: tail }] : [link];
      }
      return [{ type: "text", value: part }];
    });
}

function PrChip({ url, n }: { url: string; n: string }) {
  let host = "github.com";
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    /* keep default */
  }
  return (
    <a
      href={safeHref(url)}
      target="_blank"
      rel="noopener"
      className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 align-middle text-[12px] font-medium text-slate-600 no-underline transition-colors hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
    >
      <Favicon host={host} className="h-3 w-3 shrink-0" />#{n}
    </a>
  );
}

export function NotesInline({ text }: { text: string }) {
  const parts = text.split(NOTES_TOKEN_RE);
  return (
    <>
      {parts.map((part, i) => {
        if (!part) return null;
        if (/^nostr:/i.test(part)) return <MentionChip key={i} uri={part} />;
        if (/^https?:\/\//i.test(part)) {
          const gh = part.match(GH_REF_RE);
          if (gh) return <PrChip key={i} url={part} n={gh[3]} />;
          return <LinkChip key={i} url={part} />;
        }
        // A scheme-less domain is a link too; https is the only sane guess.
        if (BARE_DOMAIN_RE.test(part)) {
          const trimmed = part.replace(/[.,;:!?)]+$/, "");
          return <LinkChip key={i} url={`https://${trimmed}`} />;
        }
        if (part.startsWith("@")) {
          return (
            <span key={i} className="font-medium text-slate-800 dark:text-slate-100">
              {part}
            </span>
          );
        }
        // Light **bold** support — GitHub changelogs close with **Full Changelog**.
        const bold = part.split(/\*\*([^*]+)\*\*/g);
        return bold.map((seg, j) =>
          j % 2 === 1 ? (
            <strong key={`${i}-${j}`} className="font-semibold">
              {seg}
            </strong>
          ) : (
            <span key={`${i}-${j}`}>{seg}</span>
          ),
        );
      })}
    </>
  );
}
