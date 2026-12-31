/**
 * Print today's front page: check the reader's ranking, pull the desks through it,
 * have the reader's own AI write the page, then resolve and check it.
 *
 * Ported from NosFabrica/the-nostr-observer @ 0901b92 (MIT, see
 * lib/frontPage/LICENSE.observer): the `nostr-observer` skill's Steps 2–6
 * (`readiness.mjs`, `corpus.mjs`, the writer, `resolve.mjs`, `validate.mjs`). What it
 * does not do is anything after the page: no publishing, no Blossom, no archive. The
 * page lives in memory and in the reader's download, nowhere else.
 *
 * Not through the EventStore (ADR 0005), on purpose, like the relay probes it lists:
 * an edition is a MEASUREMENT of what one ranked read returned in one window. Copies of
 * the same events held from other relays would change what the page is made of, and
 * the edition code is a fingerprint of exactly that set. Nothing here caches either.
 */
import { verifyEvent, type NostrEvent } from "nostr-tools";
import type { Relay } from "applesauce-relay";
import { searchRelay } from "@/lib/searchRelay";
import { isRoutstrModels, parseModels, readRoutstrError, routstrProblem, type RoutstrModel } from "@/lib/routstr";
import { apiRoot, type AgentKey } from "@/lib/agentKeys";
import { HouseError, houseBusyFor, houseBusyWithACall, houseCall, houseFailure, isHouse } from "@/lib/houseModel";
import {
  LOOK_MAX_TOKENS,
  LOOK_TIMEOUT_MS,
  LOOKS_AT_ONCE,
  lookCandidates,
  lookForPage,
  lookMessages,
  readLook,
  topOf,
  type Look,
  type LookCandidate,
  type SeenPicture,
} from "@/lib/frontPage/look";
import {
  INTEREST_FETCH,
  INTEREST_KEPT,
  firstOfCopies,
  isAbout,
  linksTo,
  searchWords,
  type ReaderInterest,
} from "@/lib/frontPage/interests";
import { siteOf } from "@/lib/frontPage/readerSettings";
import { markPersonal } from "@/lib/frontPage/personal";
import { setScores } from "@/lib/frontPage/scores";
import { setForecast } from "@/lib/frontPage/weather";
import { setGrid } from "@/lib/frontPage/grid";
import { setLayout } from "@/lib/frontPage/layout";
import { setColumns } from "@/lib/frontPage/columns";
import { setNamedLinks, setQuoteSources, setSources } from "@/lib/frontPage/sources";
import {
  DEFAULT_TRUST_FLOOR,
  DESKS,
  INCLUDE_SPAM,
  WINDOW_SECONDS,
  belongs,
  filterFor,
  lookbackOf,
  pickRecipe,
  rankedProbe,
  recipeAddress,
} from "@/lib/frontPage/desks";
import {
  ANSWERS_DESK,
  NEEDS_RESPONSE,
  assemble,
  contextOf,
  corpusEvents,
  countResponses,
  dayRead,
  isShortReply,
  pickAnswers,
  responseFilters,
  showsResponse,
  digest,
  highlightAuthorKeys,
  streamHost,
  keptInDigest,
  profilesFrom,
  selectNotes,
  type Corpus,
  addressIn,
  payersToCheck,
  UNREAD,
} from "@/lib/frontPage/corpus";
import { EditionClock, emptyContext, setNumber, type EditionContext } from "@/lib/frontPage/edition";
import { BRAINSTORM_LINKS, type PaperLinkSet } from "@/lib/frontPage/links";
import {
  LOSS_ASKED_MAX,
  LOSS_MAX_TOKENS,
  lossBatches,
  lossesForPage,
  lossesForPlan,
  lossesKept,
  mergeReads,
  ownIn,
  ownQuestion,
  readBatch,
  withOwnLosses,
  withoutLossLead,
  withoutPosts,
  type LossBatch,
} from "@/lib/frontPage/losses";
import type { WritingEffort } from "@/lib/frontPage/observerSchedule";
import {
  PLAN_INSTRUCTION,
  PLAN_TIMEOUT_MS,
  fullBlock,
  insertHouseCss,
  parsePlan,
  writeMessage,
  type EditionPlan,
} from "@/lib/frontPage/plan";
import { noteworthy, resolve, type ResolveChange } from "@/lib/frontPage/resolve";
import { mendQuotes, tidyQuotes } from "@/lib/frontPage/mend";
import type { ServiceEvent, WriteEvent } from "@/lib/frontPage/printProgress";
import { REPAIR_OUTPUT_TOKENS, applyRepair, smallRepair } from "@/lib/frontPage/repair";
import { STYLE_FLOOR } from "@/lib/frontPage/styleFloor";
import { markVoice, voiceText } from "@/lib/frontPage/voices";
import { check, serialize, withPaperCsp, type Violation } from "@/lib/frontPage/validate";
import {
  approxTokens,
  authHeaders,
  carriesExtras,
  chatRequest,
  corpusPrefix,
  editionHeader,
  extractDocument,
  isWholePage,
  messageText,
  outputTokenLimit,
  parseStreamLine,
  planTokenLimit,
  readCompletion,
  readModelLimits,
  unfinished,
  readModelIds,
  repairMessage,
  systemPrompt,
  type CallOptions,
  type ChatMessage,
  type ModelLimits,
  type Usage,
} from "@/lib/frontPage/writer";

type ReqRelay = Pick<Relay, "req" | "url">;

/**
 * How many bytes of filter one REQ may carry. The relay advertises
 * `max_message_length: 262144` and DROPS an oversized frame with no NOTICE and no
 * CLOSED: the subscription sits silent until the idle timer, and the caller gets an
 * empty list that looks exactly like a quiet day. Under the cap because it is on the
 * whole frame.
 */
export const MAX_REQ_BYTES = 240_000;

export interface RelayAnswer {
  events: NostrEvent[];
  /** Why it ended, when it was not a clean EOSE: idle, deadline, closed: <reason>, aborted. */
  note: string | null;
}

/**
 * One REQ, drained until EOSE, CLOSED, or the relay goes quiet.
 *
 * The timeout is an IDLE window, not a deadline: a slow relay finishes and a silent one
 * is given up on. It never throws: an empty list is a supported answer everywhere, and
 * the readiness gate — not this — decides whether empty means broken. AUTH and NOTICE
 * frames never reach here (the pool answers AUTH), so an unprompted challenge cannot
 * read as the answer.
 */
export function askRelay(
  relay: ReqRelay,
  filter: Record<string, unknown>,
  { idleMs = 25_000, signal }: { idleMs?: number; signal?: AbortSignal } = {},
): Promise<RelayAnswer> {
  const size = new TextEncoder().encode(JSON.stringify(filter)).length;
  if (size > MAX_REQ_BYTES) {
    return Promise.reject(new Error(`A request of ${size} bytes is over the relay's ${MAX_REQ_BYTES}-byte budget.`));
  }
  return new Promise((done) => {
    const events: NostrEvent[] = [];
    const seen = new Set<string>();
    let finished = false;
    let idle: ReturnType<typeof setTimeout> | undefined;
    let sub: { unsubscribe: () => void } | undefined;
    const finish = (note: string | null) => {
      if (finished) return;
      finished = true;
      clearTimeout(idle);
      clearTimeout(hard);
      signal?.removeEventListener("abort", onAbort);
      // Unsubscribing sends CLOSE for a REQ the relay has not ended itself.
      queueMicrotask(() => sub?.unsubscribe());
      done({ events, note });
    };
    const touch = () => {
      clearTimeout(idle);
      idle = setTimeout(() => finish("idle"), idleMs);
    };
    const onAbort = () => finish("aborted");
    // A wall clock over the idle clock: a guard, so no read can block forever.
    const hard = setTimeout(() => finish("deadline"), idleMs * 2 + 5_000);
    if (signal?.aborted) return finish("aborted");
    signal?.addEventListener("abort", onAbort);
    touch();
    sub = relay.req([filter as never]).subscribe({
      next: (msg) => {
        if (msg.type === "EVENT") {
          // A relay can hand on anything: an event whose signature fails is someone's words
          // put in another's mouth, and the paper quotes what it reads. Dropped.
          if (msg.event?.id && !seen.has(msg.event.id) && verifyEvent(msg.event)) {
            seen.add(msg.event.id);
            events.push(msg.event);
          }
          touch();
        } else if (msg.type === "EOSE") {
          finish(null);
        } else if (msg.type === "CLOSED") {
          finish(`closed: ${(msg as { reason?: string }).reason ?? ""}`.trim());
        }
      },
      error: (err: unknown) => finish(`error: ${err instanceof Error ? err.message : String(err)}`),
      complete: () => finish(null),
    });
  });
}

/** Run tasks a few at a time. The relay has spells of not answering; do not hammer it. */
async function pool<T, R>(items: T[], width: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(width, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      out[index] = await worker(items[index]);
    }
  });
  await Promise.all(runners);
  return out;
}

// --- the ranking gate --------------------------------------------------------

export type ProbeVerdict = "ready" | "projection-pending" | "relay-unreachable";

/**
 * The Observer's link 4: the same question asked through the reader's ranking and
 * without it. Brainstorm's own gate (`useCanSearchMywot`) has already established the
 * links above it — an assistant whose scores rank, and a profile answering through the
 * reader's lens. This is the one thing that gate cannot see: cards stored but not yet
 * PROJECTED for kind 1, where the observed read returns nothing while the anonymous one
 * returns notes. Asking both is also what stops an empty window reading as broken.
 */
export async function probeRanking(
  relay: ReqRelay,
  observer: string,
  since: number,
  signal?: AbortSignal,
): Promise<ProbeVerdict> {
  const [observed, anonymous] = await Promise.all([
    askRelay(relay, rankedProbe(observer, since), { idleMs: 15_000, signal }),
    askRelay(relay, rankedProbe(null, since), { idleMs: 15_000, signal }),
  ]);
  // Only clean answers say anything: a read that timed out or was closed returned
  // nothing because nothing came back, not because the window was empty.
  if (observed.note !== null || anonymous.note !== null) return "relay-unreachable";
  return anonymous.events.length > 0 && observed.events.length === 0 ? "projection-pending" : "ready";
}

// --- a reader's topics, teams and outlets ------------------------------------

/**
 * The posts about what is `sought` in the window, through the reader's own lens, best-ranked
 * first: the relay's loose matches for its words, cut to the ones really about it (`isAbout`
 * for a topic or a team, `linksTo` for an outlet's site), the reader's own and copies left
 * out. `note` is the relay's when it didn't answer cleanly: then the list says nothing about
 * the window.
 */
async function searchInterest(
  relay: ReqRelay,
  observer: string,
  sought: Pick<ReaderInterest, "words" | "site">,
  since: number,
  until: number,
  floor: number,
  signal?: AbortSignal,
  idleMs?: number,
): Promise<RelayAnswer & { arrived: NostrEvent[] }> {
  const lens = filterFor([1, 30023], since, until, INTEREST_FETCH, observer, floor);
  const { events: found, note } = await askRelay(
    relay,
    { ...lens, search: `${lens.search} ${sought.words}` },
    { signal, ...(idleMs ? { idleMs } : {}) },
  );
  const about = (e: NostrEvent) => (sought.site ? linksTo(e, sought.site) : isAbout(e, sought.words));
  return { events: firstOfCopies(found.filter((e) => e.pubkey !== observer && about(e))), note, arrived: found };
}

/** What a print would find for a team or a topic, asked before the reader keeps it. */
export type InterestCheck =
  /** Posts about it this week from the people the reader trusts: how many, of the fifty best-ranked matches read. */
  | { state: "found"; posts: number }
  /** The relay answered, and none was about it: a quiet week, or a name nobody writes that way. */
  | { state: "quiet" }
  /** Nothing in the name can be searched for: a print would skip it. */
  | { state: "unsearchable" }
  /** The relay didn't answer: nothing can be said either way. */
  | { state: "unknown" };

/** A check looks back a week: a team or a topic can be quiet for a day and still be the right name. */
export const INTEREST_CHECK_DAYS = 7;

/**
 * Whether the people `observer` trusts wrote about `name` lately: the search a print makes
 * for a topic or a team (`pullCorpus`), over a week instead of a day, so a name can be
 * checked when it is typed and a misspelling shows before a paper is paid for. One relay
 * read, no model. Never throws: a relay that doesn't answer is `unknown`.
 */
export async function checkInterest({
  observer,
  name,
  site,
  relay = searchRelay(),
  floor = DEFAULT_TRUST_FLOOR,
  now = Math.floor(Date.now() / 1000),
  signal,
}: {
  observer: string;
  name: string;
  /** For an outlet: its site, which is what is searched and what a post must link to. */
  site?: string;
  relay?: ReqRelay | null;
  floor?: number;
  /** Seconds. */
  now?: number;
  signal?: AbortSignal;
}): Promise<InterestCheck> {
  const host = site === undefined ? undefined : siteOf(site);
  const words = site === undefined ? searchWords(name) : host;
  if (!words) return { state: "unsearchable" };
  const sought = host ? { words, site: host } : { words };
  if (!relay) return { state: "unknown" };
  try {
    const since = now - INTEREST_CHECK_DAYS * 24 * 60 * 60;
    const { events, note } = await searchInterest(relay, observer, sought, since, now, floor, signal, 10_000);
    if (note !== null) return { state: "unknown" };
    return events.length > 0 ? { state: "found", posts: events.length } : { state: "quiet" };
  } catch {
    return { state: "unknown" };
  }
}

// --- the corpus ------------------------------------------------------------

export interface PullProgress {
  desksDone: number;
  desksTotal: number;
  events: number;
}

export async function pullCorpus({
  relay,
  observer,
  until = Math.floor(Date.now() / 1000),
  floor = DEFAULT_TRUST_FLOOR,
  recentRecipes = new Set<string>(),
  interests = [],
  links = BRAINSTORM_LINKS,
  signal,
  onProgress,
}: {
  relay: ReqRelay;
  observer: string;
  until?: number;
  floor?: number;
  /** The reader's topics and teams (`readerInterests`): one more ranked search each. */
  interests?: readonly ReaderInterest[];
  /** The Kitchen's recipes recent editions ran: it keeps the best-ranked one not among them. */
  recentRecipes?: ReadonlySet<string>;
  /** Where this app's citations and bylines point. */
  links?: PaperLinkSet;
  signal?: AbortSignal;
  onProgress?: (p: PullProgress) => void;
}): Promise<Corpus> {
  const since = until - WINDOW_SECONDS;
  const total = DESKS.length + 1 + interests.length;
  let desksDone = 0;
  let events = 0;
  const report = (n: number) => {
    desksDone += 1;
    events += n;
    onProgress?.({ desksDone, desksTotal: total, events });
  };

  const results = await pool([...DESKS, null], 5, async (desk) => {
    if (desk === null) {
      // The control run: the same window, no ranking, NO FLOOR.
      const { events: control } = await askRelay(
        relay,
        { ...filterFor([1], since, until, 400, null, floor) },
        { signal },
      );
      report(0);
      return { key: "__control__", events: control, arrived: [], note: null };
    }
    // Every desk reads the fixed 24 hours but the Kitchen, which reads its own 30 days.
    const { events: found, note } = await askRelay(
      relay,
      { ...filterFor(desk.kinds, until - lookbackOf(desk), until, desk.limit, observer, floor, desk.tags) },
      { signal },
    );
    const read = belongs(desk, observer, found);
    // The Kitchen keeps one recipe: the best-ranked the last editions didn't run.
    const recipe = desk.key === "kitchen" ? pickRecipe(read, recentRecipes) : null;
    const kept = desk.key === "kitchen" ? (recipe ? [recipe] : []) : read;
    report(kept.length);
    return { key: desk.key, events: kept, arrived: found, note };
  });
  signal?.throwIfAborted();

  // A desk that timed out or was closed came back empty because nothing came back. With
  // most of them like that, the "paper" would be a relay outage written up as a quiet day,
  // so it stops here, before a model is paid to write it.
  const unanswered = results.filter((r) => r.key !== "__control__" && r.note !== null).map((r) => r.key);
  if (unanswered.length > DESKS.length / 2) {
    throw new RelayOutageError(
      `The search relay didn't answer for ${unanswered.length} of ${DESKS.length} desks. Nothing was sent to your AI; try again in a few minutes.`,
    );
  }

  const desks: Record<string, NostrEvent[]> = {};
  let control: NostrEvent[] = [];
  for (const result of results) {
    if (result.key === "__control__") control = result.events;
    else desks[result.key] = result.events;
  }

  // Bylines. Chunked: one REQ carrying every author of a busy day is the largest frame
  // this builds, and going over the cap would drop it in silence. `include:spam`
  // because a profile read names no observer and the relay closes it without one.
  const perChunk = Math.max(1, Math.floor((MAX_REQ_BYTES * 0.8) / 70));
  const namesOf = async (authors: string[]): Promise<NostrEvent[]> => {
    const chunks: string[][] = [];
    for (let at = 0; at < authors.length; at += perChunk) chunks.push(authors.slice(at, at + perChunk));
    const found = await pool(
      chunks,
      3,
      async (some) => (await askRelay(relay, { kinds: [0], authors: some, search: INCLUDE_SPAM }, { signal })).events,
    );
    return found.flat();
  };
  // A highlight's names include who wrote what it marked, and a stream's its host.
  const authorsOf = (posts: NostrEvent[]) => [
    ...new Set(posts.flatMap((e) => [e.pubkey, ...highlightAuthorKeys(e), streamHost(e) ?? e.pubkey])),
  ];
  // A read that didn't finish, asked once more.
  const readTwice = async (filter: Record<string, unknown>) => {
    const first = await askRelay(relay, filter, { signal });
    return first.note === null || signal?.aborted ? first : askRelay(relay, filter, { signal });
  };
  const rankedOnly = `observer:${observer} filter:rank:gte:${floor}`;

  // Who responded to what. Through the lens like all else, over any time since. A read that
  // fails or finds nobody says nothing about the posts, so then none is dropped for having no
  // response.
  const longNotes = (desks.notes ?? []).filter((e) => !isShortReply(e));
  const asked = [
    ...longNotes,
    ...Object.entries(desks).flatMap(([key, posts]) => (key !== "notes" && showsResponse(key) ? posts : [])),
  ];
  const ranked = new Map(results.flatMap((r) => r.arrived).map((e) => [e.id, e]));

  // The posts short notes answer. Through the lens and its floor like all else, so nobody
  // outside the reader's web of trust gets words in by being replied to, but from any day.
  // A paper without them is a poorer one, never no paper.
  const unread = [
    ...new Set(
      longNotes.flatMap((e) => {
        const id = contextOf(e)?.id;
        return id && !ranked.has(id) ? [id] : [];
      }),
    ),
  ];
  // The names of those who posted are read beside what was said of the posts.
  const posters = authorsOf([
    ...asked,
    ...Object.entries(desks).flatMap(([key, posts]) => (showsResponse(key) ? [] : posts)),
  ]);
  const filters = responseFilters(asked, observer, floor);
  const [reads, parents, posterNames] = await Promise.all([
    pool(filters, 3, readTwice),
    unread.length === 0
      ? []
      : askRelay(relay, { ids: unread, limit: unread.length, search: rankedOnly }, { signal }).then((r) => r.events),
    namesOf(posters),
  ]);
  signal?.throwIfAborted();
  const said = reads.flatMap((r) => r.events);

  // A wallet the reader trusts takes anybody's money, so who paid a zap is ranked too: a
  // profile read through the lens answers for those above the floor alone.
  const known = new Set([...ranked.values(), ...said, ...parents].filter((e) => e.kind !== 9735).map((e) => e.pubkey));
  const payers = payersToCheck(said, known);
  const trusted =
    payers.length === 0
      ? null
      : await readTwice({ kinds: [0], authors: payers, limit: payers.length, search: rankedOnly });
  signal?.throwIfAborted();
  const above = new Set(trusted?.events.map((e) => e.pubkey));
  const strangers = new Set(trusted?.note === null ? payers.filter((who) => !above.has(who)) : []);

  const counts = countResponses(asked, said, strangers);
  // What was said of articles is one read, of the posts themselves two others: without the
  // first, only the posts it was about are unread.
  const failed = filters.filter((_, i) => reads[i].note !== null);
  const responses =
    Object.keys(counts).length > 0 && failed.every((f) => "#a" in f)
      ? {
          ...(failed.length > 0
            ? Object.fromEntries(asked.filter((e) => addressIn(e) !== null).map((e) => [e.id, UNREAD]))
            : {}),
          ...counts,
        }
      : null;

  const { kept: pickedNotes, picked } = selectNotes(desks.notes ?? [], responses);
  desks.notes = pickedNotes;
  if (responses) {
    for (const key of NEEDS_RESPONSE) {
      if (key !== "notes" && desks[key]) desks[key] = desks[key].filter((e) => responses[e.id]);
    }
    const shown = Object.entries(desks).flatMap(([key, posts]) => (showsResponse(key) ? posts : []));
    const all = new Set(
      Object.values(desks)
        .flat()
        .map((e) => e.id),
    );
    const answers = pickAnswers(shown, said, observer, all);
    if (answers.length > 0) desks[ANSWERS_DESK] = answers;
  }

  // The reader's topics and teams: the same lens over the same window, the words added, so
  // the relay keeps only posts that match and ranks them. Its match is loose, so what is
  // really about each is picked here (`isAbout`). One that didn't answer is named and left
  // out: it is never written up as a quiet day for it. These never stop a print.
  const searched = await pool([...interests], 3, async (interest) => {
    const {
      events: about,
      note,
      arrived,
    } = await searchInterest(relay, observer, interest, since, until, floor, signal);
    const kept = about.slice(0, INTEREST_KEPT);
    report(kept.length);
    return { interest, events: kept, note, arrived };
  });
  signal?.throwIfAborted();
  const silent = searched.filter((r) => r.note !== null).map((r) => `${r.interest.kind}: ${r.interest.name}`);
  const answered = searched.filter((r) => r.note === null).map(({ interest, events }) => ({ interest, events }));

  // What the kept notes answer, but for the posts the paper has already.
  const held = new Set(
    Object.values(desks)
      .flat()
      .map((e) => e.id),
  );
  const wanted = new Set(
    pickedNotes.flatMap((e) => {
      const id = contextOf(e)?.id;
      return id && !held.has(id) ? [id] : [];
    }),
  );
  const answeredPosts = [...parents, ...ranked.values()].filter((e) => wanted.has(e.id));

  // The bylines still missing: of the replies, of what was searched for and of what the notes answer.
  const named = new Set(posters);
  const later = authorsOf([...(desks[ANSWERS_DESK] ?? []), ...answered.flatMap((i) => i.events), ...answeredPosts]);
  const found = [...posterNames, ...(await namesOf(later.filter((who) => !named.has(who))))];
  signal?.throwIfAborted();

  const corpus = await assemble({
    observer,
    relay: relay.url,
    floor,
    since,
    until,
    desks,
    control,
    profiles: profilesFrom(found),
    links,
    interests: answered,
    context: Object.fromEntries(answeredPosts.map((e) => [e.id, e])),
    picked,
    ...(responses ? { responses } : {}),
    read: dayRead([...ranked.values(), ...said, ...parents, ...searched.flatMap((r) => r.arrived)]),
  });
  const missing = [...unanswered, ...silent];
  return missing.length ? { ...corpus, unanswered: missing } : corpus;
}

// --- the writer ------------------------------------------------------------

/** A provider answered with a failure; `message` is written for the reader. */
export class WriterError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
    /** A Routstr node's error code (`insufficient_balance`, `payment_settlement_failed`, …), or Brainstorm AI's `X-Reason`. */
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = "WriterError";
  }
}

/**
 * No answer came: the provider was never reached, or its answer stopped arriving. Unlike an
 * answer (a key refused, a charge withheld), asking again can help, and a phone that suspends
 * the app leaves exactly these: `services/printJob` picks such a print up (`connectionLost`).
 */
export class ConnectionLostError extends WriterError {
  readonly connectionLost = true;
  constructor(message: string) {
    super(message);
    this.name = "ConnectionLostError";
  }
}

/** A provider's failed answer, as a WriterError: the words for the reader, the status and the node's code. */
function failure(status: number, body: string): WriterError {
  return new WriterError(explain(status, body), status, readRoutstrError(status, body).code);
}

/**
 * A failed answer from wherever the key reaches. Brainstorm AI says why it refuses in its own
 * headers: its reason is the error's code, so a plan's AI used up ends the print as a balance
 * run out does (`planFailureFallsBack`).
 */
async function failureOf(key: AgentKey, response: Response): Promise<WriterError> {
  if (isHouse(key.url)) {
    const failed = await houseFailure(response);
    return new WriterError(failed.message, response.status, failed.code);
  }
  return failure(response.status, await response.text().catch(() => ""));
}

/** The code of a print Brainstorm AI couldn't be asked for, the reader's session in the way. */
const HOUSE_SESSION = "house-session";

/**
 * How long a print waits for Brainstorm AI while it is busy with a call, in seconds, before each
 * time it asks again: a print's calls follow one another, and the last can hold on some ten seconds.
 */
const HOUSE_WAITS = [2, 4, 8];

/** Waits, or fails as a fetch does once it is called off. */
function pause(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    const over = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", over);
      if (signal?.aborted) reject(signal.reason);
      else resolve();
    };
    const timer = setTimeout(over, ms);
    signal?.addEventListener("abort", over);
    if (signal?.aborted) over();
  });
}

/** Brainstorm AI takes one call of a reader's at a time: one it is too busy for is asked again shortly. */
async function patientHouseCall(url: string, init: RequestInit): Promise<Response> {
  for (const wait of HOUSE_WAITS) {
    const response = await houseCall(url, init);
    const asked = houseBusyFor(response);
    if (asked === null) return response;
    response.body?.cancel().catch(() => {});
    await pause((houseBusyWithACall(response) ? Math.min(asked, wait) : asked) * 1000, init.signal);
  }
  return houseCall(url, init);
}

/**
 * A call to where the key reaches: Brainstorm AI with the reader's session (lib/houseModel
 * `houseCall`), any other provider as it is. Only a fetch that fails outright is a connection
 * lost, which a print picks up again; a session in the way ends it, in the reader's words.
 */
async function reach(key: AgentKey, url: string, init: RequestInit): Promise<Response> {
  if (isHouse(key.url)) {
    try {
      return await patientHouseCall(url, init);
    } catch (err) {
      if (!(err instanceof HouseError)) throw err;
      if (err.kind === "network") throw new ConnectionLostError(err.message);
      throw new WriterError(err.message, err.status, HOUSE_SESSION);
    }
  }
  try {
    return await fetch(url, init);
  } catch (err) {
    if (init.signal?.aborted) throw err;
    throw new ConnectionLostError("Couldn't reach your AI provider from this page.");
  }
}

/** A Routstr node charged for a call and withheld its answer: nothing more is sent to it on its own. */
const chargedForNothing = (err: unknown): boolean =>
  err instanceof WriterError &&
  (err.code === "payment_settlement_failed" || (err.status === 503 && /settle/i.test(err.message)));

/**
 * Whether a failed plan call leaves the page to be written from the digest alone: a provider
 * error, a cut-off or empty answer, the network, a busy or down upstream. A refused or
 * unfunded key, an unknown model or a charge withheld would fail the page call too (and a
 * withheld charge must never be sent again on its own), so those end the print (Amethyst's
 * `planFailureFallsBack`).
 */
export function planFailureFallsBack(err: WriterError): boolean {
  const code = err.code;
  if (chargedForNothing(err) || code === "insufficient_balance" || code === "key_not_found") return false;
  // Brainstorm AI's plan used up, or the reader's session in the way, refuses the page call as
  // it refused the plan's.
  if (code === "ai-token-quota" || code === HOUSE_SESSION) return false;
  if (code === "upstream_unavailable" || code === "upstream_rate_limit") return true;
  return err.status === null || ![401, 402, 403, 404].includes(err.status);
}

/** The search relay didn't answer enough of the run to make a paper of it. */
export class RelayOutageError extends WriterError {
  /** A relay that didn't answer is a connection lost, not an answer (see ConnectionLostError). */
  readonly connectionLost = true;
  constructor(message: string) {
    super(message);
    this.name = "RelayOutageError";
  }
}

/**
 * A failed answer in words. A Routstr node's own errors come first (lib/routstr): its 402 is a
 * balance to top up, not a dead key, and its 503 `payment_settlement_failed` charged without
 * answering, which nothing here sends again.
 */
export function explain(status: number, body: string): string {
  const routstr = routstrProblem(readRoutstrError(status, body));
  if (routstr) return routstr.text;
  if (status === 401 || status === 403)
    return "Your AI key was rejected. Check it in Settings › Assistants › AI model.";
  if (status === 402) return "Your AI key is out of credit.";
  if (status === 429) return "Your AI provider is rate-limiting this key. Try again in a minute.";
  if (status === 404) return "The provider doesn't know that model. Pick another one.";
  const said = body.replace(/\s+/g, " ").trim().slice(0, 160);
  return `Your AI provider answered with an error (${status})${said ? `: ${said}` : "."}`;
}

export interface ModelList {
  ids: string[];
  /** A Routstr node's list, with its prices in sats (`sats_pricing`); null for any other endpoint. */
  routstr: RoutstrModel[] | null;
  /** Each model's output limit and context window, where the endpoint says them. */
  limits: Map<string, ModelLimits>;
}

/** The models a key can use, with a Routstr node's prices; best guess first is the caller's job (`rankModels`). */
export async function fetchModelList(key: AgentKey, signal?: AbortSignal): Promise<ModelList> {
  const url = `${apiRoot(key.url)}/models`;
  const init = { headers: authHeaders(key), signal };
  const response = await reach(key, url, init);
  if (!response.ok) throw await failureOf(key, response);
  const json = await response.json().catch(() => null);
  return {
    ids: readModelIds(json),
    routstr: isRoutstrModels(json) ? parseModels(json) : null,
    limits: readModelLimits(json),
  };
}

/** The models a key can use, best guess first is the caller's job (`rankModels`). */
export async function fetchModels(key: AgentKey, signal?: AbortSignal): Promise<string[]> {
  return (await fetchModelList(key, signal)).ids;
}

export interface Written {
  text: string;
  usage: Usage | null;
}

/**
 * One completion, streamed so the reader sees the page arrive; non-streamed when the
 * provider refuses a stream (a 400/415/422 on the streaming request, or an answer that
 * is not an event stream). `options` (the output limit, the writing effort) go out as
 * `chatRequestBody` maps them; a provider that refuses the request outright (400 or 422)
 * while it carries them is asked once more without them, as before they existed. A call with
 * pictures is sent once.
 */
export async function writePage({
  key,
  model,
  messages,
  options = {},
  signal,
  onText,
  onEvent,
}: {
  key: AgentKey;
  model: string;
  messages: ChatMessage[];
  options?: CallOptions;
  signal?: AbortSignal;
  onText?: (chars: number) => void;
  /** What the request is doing, for the progress and its log. */
  onEvent?: (event: WriteEvent) => void;
}): Promise<Written> {
  const whole = (written: Written) => {
    onText?.(written.text.length);
    onEvent?.({ type: "content", text: written.text });
    onEvent?.({ type: "done", chars: written.text.length, usage: written.usage });
    return written;
  };
  const streamed = chatRequest(key, model, messages, true, options);
  onEvent?.({ type: "sent", streamed: true });
  const response = await reach(key, streamed.url, { ...streamed.init, signal });

  const isStream = (response.headers.get("content-type") ?? "").includes("text/event-stream");
  if (response.ok && isStream && response.body) {
    const written = await readStream(response.body, onText, onEvent);
    onEvent?.({ type: "done", chars: written.text.length, usage: written.usage });
    return written;
  }
  if (response.ok) {
    // Asked for a stream, answered in one piece: nothing to show until it is all here.
    onEvent?.({ type: "whole" });
    return whole(completed(await response.json().catch(() => null)));
  }
  // What is refused of a call with pictures is a picture, which the caller asks about apart.
  if (![400, 415, 422].includes(response.status) || messages.some((m) => m.images))
    throw await failureOf(key, response);

  const send = async (request: ReturnType<typeof chatRequest>) => {
    onEvent?.({ type: "sent", streamed: false });
    return reach(key, request.url, { ...request.init, signal });
  };
  const second = await send(chatRequest(key, model, messages, false, options));
  if (second.ok) return whole(completed(await second.json().catch(() => null)));
  if (!carriesExtras(key.url, options) || ![400, 422].includes(second.status)) throw await failureOf(key, second);
  // Refused with the limit or Deep: once more as the plain request every provider took.
  const third = await send(chatRequest(key, model, messages, false));
  if (!third.ok) throw await failureOf(key, third);
  return whole(completed(await third.json().catch(() => null)));
}

/**
 * The stream, to `[DONE]`. An `{"error": …}` frame, a `finish_reason` other than `stop`,
 * or a stream that just stops (no `[DONE]`, no `stop`) is a failure: a page cut off
 * halfway is never handed to the check as if it were the paper.
 */
export async function readStream(
  body: ReadableStream<Uint8Array>,
  onText?: (chars: number) => void,
  onEvent?: (event: WriteEvent) => void,
): Promise<Written> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  let usage: Usage | null = null;
  let finishReason: string | null = null;
  let sawDone = false;
  let firstByte = false;
  const take = (line: string) => {
    const chunk = parseStreamLine(line);
    if (chunk.error) throw new WriterError(`Your AI provider failed partway: ${chunk.error.slice(0, 160)}`);
    if (chunk.alive) onEvent?.({ type: "alive" });
    if (chunk.reasoning) onEvent?.({ type: "reasoning", text: chunk.reasoning });
    if (chunk.text) {
      text += chunk.text;
      onText?.(text.length);
      onEvent?.({ type: "content", text: chunk.text });
    }
    if (chunk.usage) usage = chunk.usage;
    if (chunk.finishReason) finishReason = chunk.finishReason;
    if (chunk.done) sawDone = true;
  };
  try {
    while (!sawDone) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!firstByte) {
        firstByte = true;
        onEvent?.({ type: "first-byte" });
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        take(line);
        if (sawDone) break;
      }
    }
    if (!sawDone) take(buffer + decoder.decode());
  } finally {
    // Done reading (or failing): let the connection go instead of draining the rest.
    reader.cancel().catch(() => {});
  }
  const why = unfinished(finishReason, { required: !sawDone });
  // With no finish reason and no [DONE], the stream was cut, not ended.
  const Failure = finishReason === null ? ConnectionLostError : WriterError;
  if (why) throw new Failure(`No paper: ${why}. Try again, or pick another model.`);
  return { text, usage };
}

/** A non-streamed answer, held to the same rule as a streamed one. */
function completed(json: unknown): Written {
  const { text, usage, finishReason, error } = readCompletion(json);
  if (error) throw new WriterError(`Your AI provider answered with an error: ${error.slice(0, 160)}`);
  const why = unfinished(finishReason, { required: false });
  if (why) throw new WriterError(`No paper: ${why}. Try again, or pick another model.`);
  return { text, usage };
}

// --- the whole run ----------------------------------------------------------

/** Repairs after the first page, each sending only what to fix: up to four page calls in all. */
export const MAX_REPAIR_ROUNDS = 3;

/** Pages that stop partway a print asks for again, in all: each is paid for as a whole one. */
export const MAX_CUT_SHORT = 2;

/** How much of the plan's lead angle the print's details show. */
export const PLAN_ANGLE_SHOWN = 240;

export type PrintStep =
  | { step: "probe" }
  | { step: "pull"; progress: PullProgress }
  | { step: "plan" }
  | { step: "write"; round: number; chars: number }
  | { step: "check"; round: number };

export type PrintResult =
  | { status: "not-ready"; reason: ProbeVerdict }
  | {
      status: "printed";
      html: string;
      corpus: Corpus;
      changes: ResolveChange[];
      quotes: number;
      usage: Usage | null;
      rounds: number;
      /** Written from a plan (two passes); false when the plan failed and the page came from the digest alone. */
      planned: boolean;
      /** The Kitchen's recipe the page cites (`recipeAddress`), so the next editions don't run it again. */
      recipe: string | null;
    }
  | { status: "refused"; violations: Violation[]; changes: ResolveChange[]; corpus: Corpus; usage: Usage | null };

/**
 * What a print has done so far, handed out as each costly step ends (`onCheckpoint`) and
 * handed back (`resume`) to pick the print up from there: the posts are not read again, and a
 * plan already paid for is not asked for twice. A page cut off halfway is not kept (a stream
 * can't be joined again, so that call is made again), but a page that came back whole and was
 * refused is: the print goes on from its fix, not from an empty page.
 */
export interface PrintCheckpoint {
  context: EditionContext;
  /** The posts as read, with the window they were read for. */
  corpus: Corpus;
  /** The posts that tell of a loss (lib/frontPage/losses), once they were asked for, and what that cost. */
  losses?: { ids: string[]; own: string[]; usage: Usage | null };
  /** Pass 1's answer once it is in (`plan` null when none came back); absent until then. */
  planned?: { plan: EditionPlan | null; usage: Usage | null };
  /** The look at the pictures for the top (`look` null when it told nothing); absent until it is done. */
  looked?: { look: Look | null; usage: Usage | null };
  /**
   * The page of the latest round the check refused, with what to fix in it and what the
   * rounds so far cost; absent until a round is refused. The next round repairs it.
   */
  refused?: {
    round: number;
    page: string;
    violations: Violation[];
    usage: Usage | null;
    /** A small fix didn't hold: what is left is repaired by asking for the whole page. */
    whole?: boolean;
  };
}

function addUsage(a: Usage | null, b: Usage | null): Usage | null {
  if (!a) return b;
  if (!b) return a;
  const sum = (x: number | null, y: number | null) => (x === null && y === null ? null : (x ?? 0) + (y ?? 0));
  return {
    promptTokens: sum(a.promptTokens, b.promptTokens),
    completionTokens: sum(a.completionTokens, b.completionTokens),
  };
}

/** The Kitchen's recipe, when the page cites it (a Source link to it): what this edition ran. */
export function citedRecipe(html: string, corpus: Corpus): string | null {
  const links = corpus.links ?? BRAINSTORM_LINKS;
  const dish = (corpus.desks.kitchen ?? []).find((e) => {
    try {
      return html.includes(links.citation(e));
    } catch {
      return false;
    }
  });
  return dish ? recipeAddress(dish) : null;
}

/**
 * Before the plan: which posts tell of a death, a grave illness or a bad injury, and in which the
 * writer says they want to die, asked of the writer's model a batch at a time
 * (lib/frontPage/losses). A batch that fails, or isn't back in `timeoutMs`, names nothing; only a
 * failure the plan would meet too (`planFailureFallsBack`) ends the print. A connection lost with
 * the app off the screen (`away`) ends the run too: it is picked up, and the posts are read then.
 */
async function findLosses({
  key,
  model,
  corpus,
  timeoutMs,
  signal,
  away,
  onEvent,
}: {
  key: AgentKey;
  model: string;
  corpus: Corpus;
  timeoutMs: number;
  signal?: AbortSignal;
  away?: () => boolean;
  onEvent?: (event: ServiceEvent) => void;
}): Promise<{ ids: string[]; own: string[]; harm: string[]; usage: Usage | null }> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal?.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(stop, timeoutMs);
  let usage: Usage | null = null;
  let asked = 0;
  let answered = 0;
  onEvent?.({ type: "screening" });
  try {
    /** One question's answer; empty for one that failed in a way the plan might not. */
    const ask = async (question: string): Promise<string> => {
      asked++;
      if (controller.signal.aborted) return "";
      try {
        const written = await writePage({
          key,
          model,
          messages: [{ role: "user", content: question }],
          options: { maxTokens: LOSS_MAX_TOKENS },
          signal: controller.signal,
        });
        usage = addUsage(usage, written.usage);
        answered++;
        return written.text;
      } catch (err) {
        if (signal?.aborted) throw err;
        // A stream cut while it is read fails with the browser's own error.
        const lost = controller.signal.aborted || err instanceof ConnectionLostError || err instanceof TypeError;
        if (lost && away?.()) throw new ConnectionLostError("Couldn't reach your AI provider from this page.");
        // What the plan would be refused for too ends the print here, before anything more is paid for.
        if (!lost && !(err instanceof WriterError && planFailureFallsBack(err))) throw err;
        return "";
      }
    };
    const read = async (batch: LossBatch) => readBatch(await ask(batch.question), batch);
    // The first alone: a key that is refused is refused once. Brainstorm AI takes one call at a time.
    const [first, ...rest] = lossBatches(corpus);
    const found = first ? [await read(first), ...(await pool(rest, isHouse(key.url) ? 1 : 3, read))] : [];
    const { losses, harm } = mergeReads(found);
    // A post that is only what a note answers can be harm to take out, never a story to run.
    const posts = new Set(corpusEvents(corpus).map((e) => e.id));
    const some = losses.filter((id) => posts.has(id)).slice(0, LOSS_ASKED_MAX);
    // Whose loss each is, before any is left out for number.
    const own = some.length > 0 ? ownIn(await ask(ownQuestion(corpus, some)), some) : [];
    onEvent?.({ type: "screened", read: answered, of: asked });
    return { ...lossesKept(some, own), harm, usage };
  } finally {
    clearTimeout(timer);
    // One that failed the print leaves no other running, or paid for.
    controller.abort();
    signal?.removeEventListener("abort", stop);
  }
}

/**
 * Pass 1: the brief, the shared prefix and the planning instruction; the answer read as a
 * plan. No plan when the answer isn't one, or the call fails in a way the page call may not
 * (`planFailureFallsBack`), or takes longer than `timeoutMs`. A failure the page call would
 * meet too (a refused key, no credit, a charge withheld) ends the print here.
 */
async function planEdition({
  key,
  model,
  system,
  prefix,
  losses,
  options,
  timeoutMs,
  signal,
  onEvent,
}: {
  key: AgentKey;
  model: string;
  system: ChatMessage;
  prefix: string;
  /** What the plan is told of the posts about a loss; empty when there is nothing to tell. */
  losses: string;
  options: CallOptions;
  timeoutMs: number;
  signal?: AbortSignal;
  onEvent?: (event: ServiceEvent) => void;
}): Promise<{ plan: EditionPlan | null; usage: Usage | null }> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal?.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(stop, timeoutMs);
  try {
    const written = await writePage({
      key,
      model,
      messages: [system, { role: "user", content: `\n\n${losses ? `${losses}\n\n` : ""}${PLAN_INSTRUCTION}`, prefix }],
      options,
      signal: controller.signal,
      onEvent: (event) => onEvent?.({ type: "plan", event }),
    });
    return { plan: parsePlan(written.text), usage: written.usage };
  } catch (err) {
    if (signal?.aborted) throw err;
    // Given up on (too slow), or failed in a way the page call might not.
    if (controller.signal.aborted) return { plan: null, usage: null };
    if (err instanceof WriterError && planFailureFallsBack(err)) return { plan: null, usage: null };
    throw err;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

/**
 * Between the plan and the page: the pictures for the top shown to the writer's model
 * (lib/frontPage/look). One picture a provider can't fetch refuses them all, so a refused look is
 * asked again a picture at a time, unless the first two are refused as well: a model that can't see
 * refuses each. One known to take no pictures isn't asked. No failure ends the print here, as the
 * page call, right after, meets any that matters; but one that was charged for does.
 */
export async function lookAtPictures({
  key,
  model,
  candidates,
  limits = null,
  signal,
}: {
  key: AgentKey;
  model: string;
  candidates: LookCandidate[];
  limits?: ModelLimits | null;
  signal?: AbortSignal;
}): Promise<{ look: Look | null; usage: Usage | null }> {
  if (candidates.length === 0 || limits?.seesPictures === false) return { look: null, usage: null };
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal?.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(stop, LOOK_TIMEOUT_MS);
  let usage: Usage | null = null;
  const seen: SeenPicture[] = [];
  let best: string | null = null;
  const ask = async (some: LookCandidate[]) => {
    const written = await writePage({
      key,
      model,
      messages: lookMessages(some),
      options: { maxTokens: LOOK_MAX_TOKENS },
      signal: controller.signal,
    });
    usage = addUsage(usage, written.usage);
    const read = readLook(written.text, some);
    if (read) seen.push(...read.seen);
    return read?.best ?? null;
  };
  const refusal = (err: unknown) => err instanceof WriterError && [400, 413, 415, 422].includes(err.status ?? 0);
  // Asks about each alone: how each failed, or null. Brainstorm AI takes one call of a reader's at a time.
  const askEach = (some: LookCandidate[]) =>
    pool(some, isHouse(key.url) ? 1 : LOOKS_AT_ONCE, (one) =>
      ask([one]).then(
        () => null,
        (err: unknown) => {
          if (chargedForNothing(err)) throw err;
          return err;
        },
      ),
    );
  try {
    try {
      best = await ask(candidates);
    } catch (err) {
      if (!refusal(err) || candidates.length === 1) throw err;
      const firstTwo = await askEach(candidates.slice(0, 2));
      // Anything but a refused picture would meet the others too.
      const other = firstTwo.find((failed) => failed !== null && !refusal(failed));
      if (other) throw other;
      if (firstTwo.includes(null)) await askEach(candidates.slice(2));
    }
  } catch (err) {
    if (signal?.aborted || chargedForNothing(err)) throw err;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
    // Whatever is still being asked when the look ends is given up on.
    stop();
  }
  return { look: seen.length > 0 ? topOf(seen, best, candidates) : null, usage };
}

/**
 * The run, start to finish: a plan, then the page from the digest, the posts in full and the
 * plan. The validator is not negotiable: a page still refused after `MAX_REPAIR_ROUNDS`
 * repairs is never returned as a page.
 */
export async function printFrontPage({
  key,
  model,
  observer,
  readerName,
  effort = "standard",
  limits = null,
  context: contextIn = emptyContext(),
  interests = [],
  links = BRAINSTORM_LINKS,
  relay = searchRelay(),
  planTimeoutMs = PLAN_TIMEOUT_MS,
  resume,
  signal,
  away,
  onStep,
  onEvent,
  onCheckpoint,
}: {
  key: AgentKey;
  model: string;
  observer: string;
  readerName: string;
  /** The writing effort: the schedule's `effort` param, or the reader's pick. */
  effort?: WritingEffort;
  /** What the endpoint says of the model's limits, for each call's output limit. */
  limits?: ModelLimits | null;
  /**
   * The edition beyond its posts: the reader's clock, its number, recent pages, the standing
   * paper. A promise is waited for after the ranking check, so it is gathered meanwhile.
   */
  context?: EditionContext | Promise<EditionContext>;
  /** The reader's topics and teams (`readerInterests`), each searched and given a part of the digest. */
  interests?: readonly ReaderInterest[];
  links?: PaperLinkSet;
  relay?: ReqRelay | null;
  planTimeoutMs?: number;
  /** An earlier run of this print, cut off: what it had done is used, not done again. */
  resume?: PrintCheckpoint;
  signal?: AbortSignal;
  /** Whether the app has left the screen during this run: a connection lost then is picked up, not passed over. */
  away?: () => boolean;
  onStep?: (step: PrintStep) => void;
  /** The run in detail, for its progress and log (lib/frontPage/printProgress). */
  onEvent?: (event: ServiceEvent) => void;
  /** What the run has done so far, each time a step worth keeping ends. */
  onCheckpoint?: (checkpoint: PrintCheckpoint) => void;
}): Promise<PrintResult> {
  let context: EditionContext;
  let corpus: Corpus;
  if (resume) {
    ({ context, corpus } = resume);
  } else {
    if (!relay) throw new WriterError("The search relay isn't configured.");
    const until = Math.floor(Date.now() / 1000);

    onStep?.({ step: "probe" });
    onEvent?.({ type: "probe" });
    const verdict = await probeRanking(relay, observer, until - WINDOW_SECONDS, signal);
    signal?.throwIfAborted();
    if (verdict !== "ready") return { status: "not-ready", reason: verdict };
    // What can't be gathered is left out: continuity never fails a print.
    context = await Promise.resolve(contextIn).catch(() => emptyContext(EditionClock.forReader(null)));
    signal?.throwIfAborted();

    corpus = await pullCorpus({
      relay,
      observer,
      until,
      recentRecipes: context.recentRecipes,
      interests,
      links,
      signal,
      onProgress: (progress) => {
        onStep?.({ step: "pull", progress });
        onEvent?.({ type: "pull", progress });
      },
    });
    onCheckpoint?.({ context, corpus });
  }

  // Before anything is written from them: the posts that need care (lib/frontPage/losses).
  let losses = resume?.losses;
  if (!losses && !resume?.planned) {
    onStep?.({ step: "plan" });
    const { harm, ...found } = await findLosses({
      key,
      model,
      corpus,
      timeoutMs: planTimeoutMs,
      signal,
      away,
      onEvent,
    });
    signal?.throwIfAborted();
    corpus = withoutPosts(corpus, harm);
    losses = found;
    onCheckpoint?.({ context, corpus, losses });
  }

  const day = corpus.read ?? dayRead(corpusEvents(corpus));
  const language = readerLanguage();
  // Every time the writer is given is already in the form it prints.
  const clock = context.clock.writing(language);
  const text = digest(corpus, undefined, clock);
  const size = { read: day.events, voices: day.voices, kept: keptInDigest(corpus) };
  // The system brief and this prefix are first, and the same, in every call of the print.
  const header = editionHeader(readerName, language, { ...context, clock }, corpus, size);
  const style = [STYLE_FLOOR, voiceText(context.voice ?? "plain")].filter(Boolean).join("\n\n");
  const prefix = corpusPrefix(text, `${header}\n\n${style}`);
  const system: ChatMessage = { role: "system", content: systemPrompt() };

  // Pass 1: the plan. Anything short of a usable plan leaves today's single pass.
  let planned = resume?.planned;
  const plannedBefore = planned !== undefined;
  if (!planned) {
    onStep?.({ step: "plan" });
    planned = await planEdition({
      key,
      model,
      system,
      prefix,
      losses: lossesForPlan(corpus, losses?.ids ?? []),
      options: { maxTokens: planTokenLimit(limits), effort },
      timeoutMs: planTimeoutMs,
      signal,
      onEvent,
    });
    signal?.throwIfAborted();
    onCheckpoint?.({ context, corpus, losses, planned });
  }
  let usage: Usage | null = addUsage(losses?.usage ?? null, planned.usage);
  const { ids: lossIds = [], own = [] } = losses ?? {};
  const plan = planned.plan && withoutLossLead(withOwnLosses(planned.plan, corpus, own), corpus, lossIds, own);
  const full = plan ? fullBlock(corpus, plan.full, clock) : null;
  // Said once, by the run that planned.
  if (!plannedBefore) {
    onEvent?.(
      plan
        ? { type: "planned", lead: plan.lead?.angle.slice(0, PLAN_ANGLE_SHOWN) ?? null, full: full?.ids.length ?? 0 }
        : { type: "plan-failed" },
    );
  }

  // The pictures that could stand at the top, seen before the page is written.
  let looked = resume?.looked;
  if (!looked && !resume?.refused) {
    looked = await lookAtPictures({
      key,
      model,
      candidates: plan ? lookCandidates(corpus, plan, lossIds) : [],
      limits,
      signal,
    });
    signal?.throwIfAborted();
    onCheckpoint?.({ context, corpus, losses, planned, looked });
  }
  usage = addUsage(usage, looked?.usage ?? null);

  // Pass 2: the page, then up to MAX_REPAIR_ROUNDS repairs.
  const first: ChatMessage[] = [
    system,
    {
      role: "user",
      content: `\n\n${writeMessage(plan, full, lossesForPage(corpus, lossIds, own, plan?.lead), lookForPage(looked?.look ?? null))}`,
      prefix,
    },
  ];
  // A page an earlier run of this print had refused is fixed, not written again: its rounds,
  // and what they cost, are this print's.
  let refused = resume?.refused ?? null;
  // What the page rounds cost, apart from the plan.
  let rounds: Usage | null = refused?.usage ?? null;
  usage = addUsage(usage, rounds);
  const ask = async (round: number, messages: ChatMessage[], fix = false): Promise<string> => {
    onStep?.({ step: "write", round, chars: 0 });
    const promptTokens = approxTokens(messages.reduce((n, m) => n + messageText(m).length, 0));
    const written = await writePage({
      key,
      model,
      messages,
      // Putting a passage right isn't the writing the reader chose an effort for.
      options: fix
        ? { maxTokens: Math.min(outputTokenLimit(limits, promptTokens), REPAIR_OUTPUT_TOKENS) }
        : { maxTokens: outputTokenLimit(limits, promptTokens), effort },
      signal,
      onText: (chars) => onStep?.({ step: "write", round, chars }),
      onEvent: (event) => onEvent?.({ type: "write", round, event }),
    });
    usage = addUsage(usage, written.usage);
    rounds = addUsage(rounds, written.usage);
    return written.text;
  };
  const judge = (round: number, page: string) => {
    onStep?.({ step: "check", round });
    onEvent?.({ type: "check", round });
    // The house stylesheet goes in before the check: what is checked and kept is what renders.
    const resolved = resolve(insertHouseCss(page), corpus);
    const mended = mendQuotes(resolved.doc, corpus);
    return { page, resolved, mended, verdict: check(resolved.doc, corpus) };
  };
  let cutShort = 0;
  /** A page from its writer, asked for again when it stops partway: half a page is never checked. */
  const writeWhole = async (round: number, messages: ChatMessage[]): Promise<string> => {
    for (;;) {
      const page = extractDocument(await ask(round, messages));
      if (!page) throw new WriterError("Your AI answered without a page. Try again, or pick another model.");
      if (isWholePage(page)) return page;
      if (cutShort === MAX_CUT_SHORT) {
        throw new WriterError(
          "No paper: the page stopped before it was finished, each time. Try again, or pick another model.",
        );
      }
      cutShort++;
      onEvent?.({ type: "cut-short", round });
    }
  };
  /** The page `before` left with less to fix, for what that takes (lib/frontPage/repair); null when it doesn't hold. */
  const fixed = async (round: number, before: NonNullable<PrintCheckpoint["refused"]>) => {
    const doc = resolve(insertHouseCss(before.page), corpus).doc;
    let answer: string;
    try {
      answer = await ask(round, smallRepair(before.page, doc, before.violations, corpus, clock), true);
    } catch (err) {
      // What would refuse the whole page's call too ends the print, as it does the plan's.
      const lost = err instanceof ConnectionLostError;
      if (signal?.aborted || lost || !(err instanceof WriterError) || !planFailureFallsBack(err)) throw err;
      return null;
    }
    const page = applyRepair(before.page, answer);
    if (page === null) return null;
    const judged = judge(round, page);
    return judged.verdict.violations.length < before.violations.length ? judged : null;
  };
  const last = 1 + MAX_REPAIR_ROUNDS;
  for (let round = refused ? refused.round + 1 : 1; round <= last; round++) {
    let judged: ReturnType<typeof judge> | null = null;
    // One that didn't hold is the last this print tries.
    let whole = refused?.whole ?? false;
    if (refused && !whole) {
      judged = await fixed(round, refused);
      if (!judged) {
        whole = true;
        onEvent?.({ type: "repair-whole", round });
      }
    }
    if (!judged) {
      const messages = refused
        ? [
            ...first,
            { role: "assistant" as const, content: refused.page },
            { role: "user" as const, content: repairMessage(refused.violations) },
          ]
        : first;
      judged = judge(round, await writeWhole(round, messages));
    }
    const { page, resolved, mended, verdict } = judged;
    onEvent?.({
      type: "checked",
      round,
      last: round === last,
      quotes: verdict.quotes.length,
      violations: verdict.violations.length,
      removed: noteworthy(resolved.changes).length,
      mended,
      found: verdict.violations,
    });
    if (verdict.violations.length === 0) {
      // The page as checked (settled after a round trip), with the app's own CSP: it
      // may leave the sandbox, as a Download or on the reader's Observer site.
      // What is the reader's own is marked, so the copy they publish can leave it out. Both by the
      // post the writer cited, which the passage may tell of, and by the one its quote is from.
      markPersonal(verdict.doc, corpus);
      // A quote's source is the post its words are from (./sources): before the steps below, which
      // go by what a passage cites. A link that names a post by its title opens that post, likewise,
      // and a column's line on a stream, a listing or an event says what its post does (./columns).
      setQuoteSources(verdict.doc, corpus);
      setNamedLinks(verdict.doc, corpus);
      setColumns(verdict.doc, corpus, context.clock, language);
      markPersonal(verdict.doc, corpus);
      // The quotes are checked and placed by now, so their posts' marks can go (./mend).
      tidyQuotes(verdict.doc);
      // The reader's weather is the app's to set, after the check: the service's own figures,
      // always under the nameplate, always marked as theirs. No model is sent where they are.
      setForecast(verdict.doc, context.forecast);
      // So are their teams' scores (./scores), for the same reasons.
      setScores(verdict.doc, context.scores, { clock, language, now: Date.now() / 1000 });
      // A column set across a width the house stylesheet has no rule for gets one (./grid).
      setGrid(verdict.doc);
      // The lead first, whoever wrote the page: order, columns and the lead's picture (./layout).
      setLayout(verdict.doc, corpus);
      // Who each source is, and a link on the people a story names (./sources). After the
      // layout, which tells the lead's picture by the links the writer set.
      setSources(verdict.doc, corpus);
      // The paper's number is the app's to say, as its weather is.
      setNumber(verdict.doc, context.number);
      markVoice(verdict.doc, context.voice ?? "plain");
      const html = withPaperCsp(serialize(verdict.doc));
      return {
        status: "printed",
        html,
        corpus,
        changes: resolved.changes,
        quotes: verdict.quotes.length,
        usage,
        rounds: round,
        planned: plan !== null,
        recipe: citedRecipe(html, corpus),
      };
    }
    if (round === last) {
      return { status: "refused", violations: verdict.violations, changes: resolved.changes, corpus, usage };
    }
    // The writer's own page (without the inserted stylesheet) and what to fix in it; the
    // pages of earlier rounds are not sent again.
    refused = { round, page, violations: verdict.violations, usage: rounds, whole };
    onCheckpoint?.({ context, corpus, losses, planned, looked, refused });
  }
  // Unreachable: the last round always returns.
  throw new WriterError("The page could not be checked.");
}

/** The reader's language for the paper: the browser's own, which is what they read the app in. */
function readerLanguage(): string | null {
  return typeof navigator !== "undefined" && navigator.language ? navigator.language : null;
}
