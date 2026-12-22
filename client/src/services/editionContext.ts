/**
 * What a print knows beyond the day's posts, gathered before it runs: the reader's clock,
 * the edition's number, the last front pages, the masthead, motto and sections the newest
 * editions announced, and the Kitchen's recipes recently run. From the reader's Observer
 * site, the site of the runner their schedule names, and this browser's own prints.
 * Amethyst's `FrontPagePrinter.editionContext`. Never fails a print: what can't be read is
 * left out.
 */
import { accountKey } from "@/lib/accountStorage";
import { readBlob } from "@/lib/blobCache";
import {
  EditionClock,
  editionNumber,
  printedNumber,
  recentHeadlines,
  recentRecipes,
  standingPaper,
  type EditionContext,
  type KnownEdition,
} from "@/lib/frontPage/edition";
import { utcDay, type EditionEntry } from "@/lib/frontPage/observerSite";
import type { VoiceId } from "@/lib/frontPage/readerSettings";
import { writtenIn } from "@/lib/frontPage/voices";
import { fetchBlob, leadHeadline } from "@/services/observerSite";

/** How many of the newest editions are read back for the masthead, motto and sections. */
export const PAGES_READ_BACK = 7;

/** How many of this browser's own prints it remembers, per account. */
const PRINTS_KEPT = 60;

/**
 * How many older pages are fetched, all at once, when no page in hand is in the voice this
 * paper is written in: the motto and the sections come from such a page only.
 */
export const VOICE_PAGES_FETCHED = 3;

/** How long a site's page is waited for, before the print goes on without it. */
const PAGE_TIMEOUT_MS = 8_000;

/** One print this browser made: its day (the UTC day that names the site's file), headline and recipe. */
export interface LocalPrint {
  day: string;
  headline: string | null;
  recipe: string | null;
}

const printsKey = (pubkey: string) => accountKey("frontPage:prints", pubkey);

/** This browser's own prints for the account, newest first. */
export function readLocalPrints(pubkey: string): LocalPrint[] {
  try {
    const raw = localStorage.getItem(printsKey(pubkey));
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(list)) return [];
    return list
      .filter((e): e is LocalPrint => !!e && typeof e === "object" && typeof (e as LocalPrint).day === "string")
      .map((e) => ({
        day: e.day,
        headline: typeof e.headline === "string" ? e.headline : null,
        recipe: typeof e.recipe === "string" ? e.recipe : null,
      }));
  } catch {
    return [];
  }
}

/** A print made here, remembered for the next editions (its day's earlier one is replaced). */
export function rememberLocalPrint(pubkey: string, print: LocalPrint) {
  try {
    const kept = [print, ...readLocalPrints(pubkey).filter((p) => p.day !== print.day)].slice(0, PRINTS_KEPT);
    localStorage.setItem(printsKey(pubkey), JSON.stringify(kept));
  } catch {
    // Private window or full storage: the next print knows less.
  }
}

/** A page this browser holds, or null. */
async function held(sha256: string): Promise<string | null> {
  try {
    return await readBlob(sha256.toLowerCase());
  } catch {
    return null;
  }
}

export interface EditionHistory {
  /** The reader's own Observer site's editions. */
  site: readonly EditionEntry[];
  /** The editions on the site of the runner the reader's schedule names; none without one. */
  runnerSite?: readonly EditionEntry[];
  /** Where either site's files are. */
  servers: readonly string[];
  /** This tab's last paper, when it has one: html and when it was printed (ms). */
  session?: { html: string; printedAt: number } | null;
}

/**
 * The edition's context as of a print at `now` (ms) for `pubkey`, on the schedule's `zone`
 * (else this browser's). The newest edition's page may be fetched from a site, and a few older
 * ones when none in hand is in this paper's voice; the rest only if this browser holds them.
 */
export async function loadEditionContext({
  pubkey,
  history,
  zone,
  voice,
  now = Date.now(),
  signal,
}: {
  pubkey: string;
  history: EditionHistory;
  zone: string | null;
  /** The voice this paper is written in; none is plain. */
  voice?: VoiceId;
  now?: number;
  signal?: AbortSignal;
}): Promise<EditionContext> {
  const today = utcDay(now);
  const local = readLocalPrints(pubkey);
  const fromSites = [...history.site, ...(history.runnerSite ?? [])];
  const session = history.session ?? null;
  const known: KnownEdition[] = [
    ...fromSites.map((e) => ({ day: e.day, headline: e.headline ?? null })),
    ...local,
    ...(session ? [{ day: utcDay(session.printedAt), headline: leadHeadline(session.html) }] : []),
  ];

  // The pages of the newest days: this tab's paper is in hand, a site's is fetched by hash. A day
  // may have two, the reader's own print and the Assistant's, each in its own voice.
  type Page = { day: string; at: number; html: string | null; sha256: string | null; own: boolean };
  const toPage = (e: EditionEntry, own: boolean): Page => ({
    day: e.day,
    at: e.printedAt ?? Date.parse(`${e.day}T12:00:00Z`) / 1000,
    html: null,
    sha256: e.sha256,
    own,
  });
  const pages: Page[] = [
    ...history.site.map((e) => toPage(e, true)),
    ...(history.runnerSite ?? []).map((e) => toPage(e, false)),
  ];
  if (session) {
    pages.push({
      day: utcDay(session.printedAt),
      at: session.printedAt / 1000 + 0.5,
      html: session.html,
      sha256: null,
      own: true,
    });
  }
  pages.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : b.at - a.at));
  const days = new Set([...new Set(pages.map((p) => p.day))].slice(0, PAGES_READ_BACK));
  const recent = pages.filter((p) => days.has(p.day));
  const newest = recent.at(0);

  const fetched = async (page: Page) => {
    if (page.sha256 === null) return;
    page.html = await fetchBlob(page.sha256, [...history.servers], { signal, timeoutMs: PAGE_TIMEOUT_MS }).catch(
      () => null,
    );
  };
  await Promise.all(
    recent.map(async (page) => {
      if (page.sha256 !== null) page.html = await held(page.sha256);
      if (page === newest && page.html === null) await fetched(page);
    }),
  );
  // With the newest page out of reach the servers are too: no more is asked of them.
  const wanted = voice ?? "plain";
  if (newest?.html && !recent.some((p) => p.html !== null && writtenIn(p.html) === wanted)) {
    const older = recent.filter((p) => p.html === null);
    // The Assistant's papers are plain so far: for another voice, the reader's own come first.
    if (wanted !== "plain") older.sort((a, b) => Number(b.own) - Number(a.own));
    await Promise.all(older.slice(0, VOICE_PAGES_FETCHED).map(fetched));
  }

  const clock = EditionClock.forReader(zone);
  // A count of the papers known here falls short of the ones printed: another browser's, or
  // the Assistant's own. So the last paper's own number is gone on from, unless this print
  // takes its place: the same file, on the same day of the reader's.
  const counted = editionNumber(
    known.map((e) => e.day),
    today,
  );
  const last = newest?.html ? printedNumber(newest.html) : null;
  const again = newest?.day === today && clock.day(Math.floor(newest.at)) === clock.day(Math.floor(now / 1000));

  return {
    paper: standingPaper(
      recent.map((p) => p.html).filter((html): html is string => !!html),
      voice,
    ),
    number: last === null ? counted : again ? last : Math.max(counted, last + 1),
    recent: recentHeadlines(known, today),
    clock,
    recentRecipes: recentRecipes(local, today),
  };
}
