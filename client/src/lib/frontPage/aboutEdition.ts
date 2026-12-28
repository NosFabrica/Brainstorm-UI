import { BRAINSTORM_LINKS } from "@/lib/frontPage/links";
import { editionFullDate } from "@/lib/frontPage/printProgress";
import { formatClock } from "@/lib/scheduledTasks";
import type { Printed } from "@/services/printJob";

/** Words a minute, as a newspaper is read. */
const PACE = 230;

interface Group {
  title: string;
  rows: { label: string; value: string }[];
}

/** What the page itself says: how long it takes to read, and how many posts it leads to. */
function readPage(html: string): { minutes: number; posts: number } | null {
  if (!html) return null;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const posts = new Set<string>();
  for (const a of Array.from(doc.querySelectorAll("a[href]"))) {
    const cited = BRAINSTORM_LINKS.cited(a.getAttribute("href") ?? "");
    if (cited) posts.add(JSON.stringify(cited));
  }
  doc.querySelectorAll("style, script, title").forEach((el) => el.remove());
  const words = doc.documentElement.textContent?.trim().split(/\s+/).filter(Boolean).length ?? 0;
  return { minutes: Math.max(1, Math.round(words / PACE)), posts: posts.size };
}

function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  return s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} min`;
}

/**
 * What "About this edition" says: the paper, what it drew on, and how it was made. Only what
 * the edition recorded or its page shows: a line nobody knows is left out, never guessed. Of a
 * paper read back from the Observer site less is known (its tokens and its time stay on the
 * device that printed it).
 */
export function aboutEdition(page: Printed, zone: string): Group[] {
  const read = readPage(page.html);
  const date = editionFullDate(page.printedAt, zone);
  const tokens = (page.usage?.promptTokens ?? 0) + (page.usage?.completionTokens ?? 0);
  const posts = page.events?.toLocaleString();
  const groups: { title: string; rows: [string, string | false | undefined][] }[] = [
    {
      title: "The paper",
      rows: [
        ["Printed", page.dayOnly ? date : `${date}, ${formatClock(page.printedAt, zone)}`],
        ["Edition", !!page.code && `No. ${page.code}`],
        ["Reading time", !!read && `About ${read.minutes} min`],
      ],
    },
    {
      title: "What it drew on",
      rows: [
        ["Posts read", posts && (page.people ? `${posts}, from ${page.people.toLocaleString()} people` : posts)],
        ["Posts linked", !!read?.posts && read.posts.toLocaleString()],
        ["Quotes checked", page.quotes?.toLocaleString()],
        ["Searches that didn't answer", !!page.unanswered && String(page.unanswered)],
      ],
    },
    {
      title: "How it was made",
      rows: [
        ["Written by", page.by],
        ["Model", page.model],
        ["Tokens used", tokens > 0 && tokens.toLocaleString()],
        ["Printed in", !!page.tookMs && duration(page.tookMs)],
        ["Check", page.rounds === 2 && "Fixed once"],
      ],
    },
  ];
  return groups
    .map(({ title, rows }) => ({
      title,
      rows: rows.flatMap(([label, value]) => (value ? [{ label, value }] : [])),
    }))
    .filter((g) => g.rows.length > 0);
}
