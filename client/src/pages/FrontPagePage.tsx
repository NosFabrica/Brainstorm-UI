import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { stepBack } from "@/lib/historyState";
import { Link, useLocation, useSearch } from "wouter";
import {
  AlarmClock,
  AlertTriangle,
  Check,
  ChevronRight,
  Eye,
  Globe,
  Hourglass,
  Loader2,
  Lock,
  Newspaper,
  Palette,
  Pencil,
  Printer,
  RotateCcw,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { SectionHeader } from "@/components/ui/section-header";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { TooltipProvider } from "@/components/ui/tooltip";
import { editionPath, mergeSiteEditions, observerUrl, type EditionEntry } from "@/lib/frontPage/observerSite";
import { observerToday, type Edition } from "@/lib/frontPage/today";
import { fetchBlob, leadHeadline } from "@/services/observerSite";
import { useObserverSite } from "@/hooks/useObserverSite";
import { useRunnerSite } from "@/hooks/useRunnerSite";
import { rememberedObserverRunner, rememberObserverRunner } from "@/lib/eventCache";
import {
  cancelPrint,
  confirmPublish,
  declinePublish,
  dismissPending,
  offerPublish,
  readLast,
  readWhole,
  readPublish,
  rememberedLook,
  rememberLook,
  settlePending,
  startPrint,
  usePrintJob,
  writePublish,
  type Printed,
  type PublishState,
  type Run,
  observerNoticeSeen,
} from "@/services/printJob";
import {
  PLANNING,
  editionDate,
  editionFullDate,
  editionIsNear,
  editionTabs,
  elapsed,
  statusLine,
  writeDetail,
  writeLine,
  type PrintProgress,
} from "@/lib/frontPage/printProgress";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useCanSearchMywot } from "@/hooks/useCanSearchMywot";
import { useScoringStatus } from "@/hooks/useScoringStatus";
import { useTrustProviderStatus } from "@/hooks/useTrustProviderStatus";
import { useQueryClient } from "@tanstack/react-query";
import { wotStepOf, type WotStep } from "@/lib/frontPage/setupSteps";
import { useHasMywot } from "@/hooks/useHasMywot";
import { useAgentKeys } from "@/hooks/useAgentKeys";
import { useHouseModel } from "@/hooks/useHouseModel";
import { HOUSE_NAME, houseKey, isHouse } from "@/lib/houseModel";
import { useHouseChoice } from "@/hooks/useHouseChoice";
import { FEATURES } from "@/config/featureFlags";
import { useIsMobile } from "@/hooks/use-mobile";
import { logout } from "@/accounts/login-flow";
import { apiRoot, providerName, type AgentKey } from "@/lib/agentKeys";
import { sameKey } from "@/lib/assistantKeys";
import { noteworthy, type ResolveChange } from "@/lib/frontPage/resolve";
import type { Violation } from "@/lib/frontPage/validate";
import { DESKS, shortNpub } from "@/lib/frontPage/desks";
import { cn } from "@/lib/utils";
import { dropUnownedModels, readModel, writeModel } from "@/lib/frontPage/modelMemory";
import { withPaperCsp } from "@/lib/frontPage/validate";
import { LOOK_GROUND, loadLook, wornLook } from "@/lib/frontPage/looks";
import { PAPER_GROUND, dressPaper, loadPaperFonts, paperFontsNow, type PaperFaces } from "@/lib/frontPage/skin";
import { PAPER_FACES_WAIT_MS, loadPaperFaces, paperFacesNow, paperFacesSoFar } from "@/services/paperFaces";
import { useRootDark } from "@/hooks/useRootDark";
import { isInstalledApp } from "@/lib/installedApp";
import {
  observerEffort,
  observerKeyChoice,
  observerModel,
  namesHouse,
  pickObserverKey,
  printedTodayZone,
  withHouseKey,
  emptyObserverSchedule,
  withObserverEffort,
  withObserverKey,
  withObserverModel,
  withRememberedModel,
  type WritingEffort,
} from "@/lib/frontPage/observerSchedule";
import { browserTimeZone, readTask, type TaskTags } from "@/lib/scheduledTasks";
import { useObserverSchedule } from "@/hooks/useObserverSchedule";
import { TODAY, type StandPaper } from "@/components/frontPage/Newsstand";
import { PaperBar, type BarAction, type BarOpen } from "@/components/frontPage/PaperBar";
import { aboutEdition } from "@/lib/frontPage/aboutEdition";
import { withFacts } from "@/lib/frontPage/editionFacts";
import { followPaper, type Following, type PaperRoom } from "@/lib/frontPage/reading";
import { FirstRun, type FoundOutcome } from "@/components/frontPage/FirstRun";
import { withFirstRunAnswers, type FirstRunAnswers } from "@/lib/frontPage/firstRun";
import { firstRunSeen, markFirstRunSeen } from "@/lib/frontPage/firstRunSeen";
import {
  STANDING_LOOK,
  PRIVATE_BY_DEFAULT,
  privateSections,
  withPrivateSections,
  type LookId,
} from "@/lib/frontPage/readerSettings";
import {
  MorningScreen,
  MorningTrouble,
  missedSays,
  morningSays,
  morningTitle,
  useMorningPaper,
  type ScheduleSites,
} from "@/components/frontPage/yourPaper/Morning";
import { WriterScreen, modelFor, type WriterChoice } from "@/components/frontPage/yourPaper/Writer";
import { InsideScreen, contentsOf, contentsSay, withContents } from "@/components/frontPage/yourPaper/Inside";
import { NameScreen, dressOf, dressSays, withDress } from "@/components/frontPage/yourPaper/NameAndLook";
import { ReadersScreen, readersSay, type ReadersChoice } from "@/components/frontPage/yourPaper/Readers";
import { ObserverLinks } from "@/components/frontPage/yourPaper/ObserverLinks";
import { PlanLimit } from "@/components/frontPage/yourPaper/PlanLimit";
import {
  LockedSettings,
  PaperStatus,
  PrintButton,
  assistantPrintsNext,
} from "@/components/frontPage/yourPaper/PrintNow";
import {
  RowTrouble,
  SettingsList,
  type Setting,
  type SettingsHandle,
} from "@/components/frontPage/yourPaper/SettingsList";
import { useKeyModels } from "@/hooks/useKeyModels";
import { SAVED, useScheduleEdits, type Saved } from "@/hooks/useScheduleEdits";
import { useNow } from "@/hooks/useNow";
import { useReadingBars } from "@/hooks/useReadingBars";
import { RoutstrPrintNote } from "@/components/settings/RoutstrPanel";

/**
 * Today's front page: the Nostr Observer's daily paper, written from the reader's own
 * web of trust by the reader's own AI key. One page in every state: the paper fills it
 * (today's when there is one, printed here, in Amethyst, or anywhere else; else the latest,
 * dated), one bar over it says which paper it is and steps aside while it is read, and everything about the reader's paper (printing,
 * delivery, publishing) is the "Your paper" panel at the side, a sheet on a phone. With "Publish to my Observer"
 * on, each clean paper also goes to the reader's public Observer site (quartz
 * `plans/2026-11-11-observer-site.md`), and the bar's list of papers reads the earlier ones
 * back from it. The just-printed paper also survives a reload of this tab.
 */

const AI_SETTINGS = "/settings?tab=assistants&view=ai";

/** An edition read back from the site, as the page shows it; empty html until fetched. */
function fromEntry(entry: EditionEntry, html: string): Printed {
  return {
    html,
    code: entry.code ?? "",
    model: entry.model,
    printedAt: entry.printedAt ? entry.printedAt * 1000 : Date.parse(`${entry.day}T12:00:00Z`),
    dayOnly: !entry.printedAt,
    events: entry.posts,
    quotes: entry.quotesVerified,
    rounds: 1,
    usage: null,
    changes: [],
  };
}

interface SiteState {
  editions: EditionEntry[];
  servers: string[];
  exists: boolean;
  /** `servers` is final; until then none is "not known yet" (`SiteView.settled`). */
  settled?: boolean;
}

type SettingId = "morning" | "writer" | "inside" | "name" | "readers";
/** What a schedule not made yet keeps out of the published copy: the standing choice. */
const NO_SCHEDULE_PRIVATE = [...PRIVATE_BY_DEFAULT];

const HEX_KEY = /^[0-9a-f]{64}$/;

/** Where Brainstorm keeps the reader's Blossom servers (Settings › Messages › File servers). */
const FILE_SERVERS_SETTINGS = "/settings?tab=messages&focus=file-servers";

// --- the page --------------------------------------------------------------------

const IDLE_RUN: Run = { state: "idle" };
const FRONT_PAGE = "/front-page";

/** `?day=YYYY-MM-DD`: a past edition to read; anything else is no day. */
function dayParam(search: string): string | null {
  const day = new URLSearchParams(search).get("day");
  return day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}
const IDLE_PUBLISH: PublishState = { state: "idle" };

export default function FrontPagePage() {
  const user = useActiveAccountDisplay();
  // Everything below is one account's: its paper, its site, the editions fetched from
  // it, a publish in flight. Switching accounts starts it over instead of showing the
  // last account's under the new one's name (or publishing it to the new one's site).
  return <FrontPageBody key={user?.pubkey ?? "signed-out"} user={user} />;
}

function FrontPageBody({ user }: { user: ReturnType<typeof useActiveAccountDisplay> }) {
  const pubkey = user?.pubkey ?? null;
  const readerName = user?.displayName || (pubkey ? shortNpub(pubkey) : "");
  const keys = useAgentKeys();
  // Brainstorm AI prints for a reader with no AI key of their own (lib/houseModel).
  const house = useHouseModel(pubkey);
  // Brainstorm AI named as this account's model, over any key it saved (lib/houseChoice).
  const [houseNamed, nameHouse] = useHouseChoice(pubkey);
  const mywot = useHasMywot();
  const { canUseMywot, hasMywot, isSearchObserver, observerCheckedAt } = useCanSearchMywot();
  const queryClient = useQueryClient();

  // The print is the app's (services/printJob), not this page's: it keeps running while the
  // reader is elsewhere in Brainstorm, and this page shows it, or how it ended, when open.
  const job = usePrintJob(pubkey);
  const [stored] = useState<Printed | null>(() => (pubkey ? readLast(pubkey) : null));
  const page = job ? job.paper : stored;
  const run: Run = job?.run ?? IDLE_RUN;
  const publishState: PublishState = job?.publish ?? IDLE_PUBLISH;
  // The reader's Observer site: today's edition when another device printed it, and the
  // past editions. From the store, and so from this device's copy on the first render;
  // asked again when the page is shown after a while away, so a paper a device printed
  // meanwhile is known before today is worked out (hooks/useObserverSite).
  const held = useObserverSite(pubkey);
  // A publish's answer is the site as it now stands: shown without waiting for the store.
  const published = job?.published;
  const site = useMemo<SiteState | null>(
    () =>
      published
        ? {
            editions: published.editions,
            servers: [...new Set([...published.servers, ...(held?.servers ?? [])])],
            exists: true,
            settled: true,
          }
        : held,
    [published, held],
  );
  // Editions fetched from the site, by sha256 (a day reprinted is other bytes): html, or
  // null when no server had them.
  const [fetched, setFetched] = useState<Record<string, string>>({});
  // Editions no server had, by the server list they were asked of: a later, longer list (the
  // reader's own arriving after the manifest's hints) asks again.
  const [missed, setMissed] = useState<Record<string, string>>({});

  // The page is a paper: today's (this tab's print, or one on the site printed today) or,
  // with none, the latest, said to be that day's and never today's. A reader with no papers
  // at all is told the first one founds theirs. Today is the spec's rule for a scheduled print, the
  // one the "already printed today" hint uses: a calendar day in the schedule's zone when
  // there is one this account can read, else in the viewer's. The schedule's read is shared
  // with the card (one ask, one decrypt). `now` ticks each minute (paused while hidden), so
  // the page turns over at midnight.
  const now = useNow(60_000);
  const scheduleState = useObserverSchedule();
  const swallowStrayClick = useUnlockGuard(scheduleState.status);
  const allKeys = useMemo(() => (keys.status === "ready" ? keys.keys : []), [keys]);
  // The plan's migration: Brainstorm's first edit writes the model this account remembered
  // in this browser, and never one remembered before the key named its account.
  useEffect(dropUnownedModels, []);
  const migrate = useMemo(
    () => (doc: TaskTags) => (pubkey ? withRememberedModel(doc, allKeys, (url) => readModel(pubkey, url)) : doc),
    [allKeys, pubkey],
  );
  // Everything the panel changes goes through here, and everything below reads the schedule as
  // those edits leave it (hooks/useScheduleEdits).
  const edits = useScheduleEdits(scheduleState, pubkey, migrate);
  const { doc: scheduleDoc, schedule: syncedSchedule } = edits;
  // Whether the reader's papers go on their public page: this session's choice, else the
  // schedule's once it is open (services/printJob), so it is read again whenever either changes.
  const [publishTurned, setPublishTurned] = useState(0);
  const publish = useMemo(
    () => (pubkey ? readPublish(pubkey) : true),
    [pubkey, publishTurned, scheduleState.status, scheduleDoc], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const todayZone = printedTodayZone(syncedSchedule, browserTimeZone());

  // The runner the reader's own signed schedule names (its one public `p`; NIP-FB, Runner):
  // their Brainstorm Assistant prints their paper as its own Observer site, which is read
  // beside theirs. A site from any other key that tags them is never asked for.
  const runners = syncedSchedule?.runners ?? scheduleState.runners;
  const named = runners.length === 1 && HEX_KEY.test(runners[0]) && runners[0] !== pubkey ? runners[0] : null;
  // Until the schedule is read, the runner it named last time on this device: its site is
  // then in the store from boot (lib/eventCache), so their paper is on the first render.
  const scheduleLoading = scheduleState.status === "loading";
  const runner = named ?? (scheduleLoading && pubkey ? rememberedObserverRunner(pubkey) : null);
  // Remembered once the schedule says, a runner or none; a read no relay answered says nothing.
  useEffect(() => {
    if (!pubkey) return;
    if (named) rememberObserverRunner(pubkey, named);
    else if (!scheduleLoading && scheduleState.checkedAt !== null) rememberObserverRunner(pubkey, null);
  }, [pubkey, named, scheduleLoading, scheduleState.checkedAt]);
  // From the store, so a late site shows when it lands, and a silence is said (`failed`).
  const runnerSite = useRunnerSite(runner, pubkey);
  const runnerShown = runnerSite?.status === "ready" ? runnerSite.view : null;
  // Either site's files are fetched by hash from wherever they are: the runner uploads to
  // the reader's own servers, and every download is checked against its hash.
  const sites: SiteState | null = useMemo(() => {
    if (!runner) return site;
    return {
      editions: site?.editions ?? [],
      servers: [...new Set([...(site?.servers ?? []), ...(runnerShown?.servers ?? [])])],
      exists: !!site?.exists,
      settled: !!site?.settled && !!runnerShown?.settled,
    };
  }, [site, runner, runnerShown]);
  const scheduleSites: ScheduleSites = useMemo(
    () => ({
      // Null while the reader's own site is unknown: no warning rests on a silence.
      reader: site ? site.editions : null,
      runner: runner ? (runnerShown ? runnerShown.editions : null) : [],
      runnerFailed: runnerSite?.status === "failed",
    }),
    [site, runner, runnerShown, runnerSite?.status],
  );
  const { today, past } = useMemo(
    () =>
      observerToday({
        site: site?.editions ?? [],
        runnerSite: runnerShown?.editions ?? [],
        session: page,
        now,
        zone: todayZone,
      }),
    [site, runnerShown, page, now, todayZone],
  );
  const when: When = useMemo(() => ({ now, zone: todayZone }), [now, todayZone]);

  // The key to print with: the schedule's `key` (its endpoint and last four characters,
  // one choice for every app), else the first. One chosen here that the schedule didn't take
  // holds on this device, until the schedule changes.
  const scheduleEventId = scheduleState.status === "ready" ? scheduleState.eventId : null;
  const [writerHere, setWriterHere] = useState<{
    eventId: string | null;
    key: AgentKey;
    effort: WritingEffort;
  } | null>(null);
  const here =
    writerHere && writerHere.eventId === scheduleEventId && allKeys.some((k) => sameKey(k, writerHere.key))
      ? writerHere
      : null;
  const picked = here?.key ?? null;
  // Brainstorm AI prints over the reader's keys when they named it, here or in Settings, or
  // the schedule does (its `key` is HOUSE_KEY_URL); a key picked here since wins.
  const houseWins = house.status === "ready" && !picked && (houseNamed || namesHouse(syncedSchedule));
  const ownKey =
    keys.status === "ready" && !houseWins
      ? (picked ?? pickObserverKey(syncedSchedule, allKeys) ?? allKeys[0] ?? null)
      : null;
  // With none of their own, Brainstorm AI prints: held still, as a key is, across renders.
  const houseEntry = useMemo(() => (house.status === "ready" ? houseKey() : null), [house.status]);
  // Nothing saved, or nothing this account can read: Brainstorm AI. A key that is there but
  // locked, or whose signer didn't answer, is asked for instead (its row says how).
  const noOwnKey =
    houseWins || keys.status === "none" || keys.status === "unreadable" || (keys.status === "ready" && !ownKey);
  const key = ownKey ?? (noOwnKey ? houseEntry : null);
  const printsWithHouse = !!key && isHouse(key.url);
  // Whether the schedule's settings are this key's: no `key` (the default applies) or one
  // naming this key's endpoint. Another endpoint's model is not this one's, nor is any
  // Brainstorm AI's, which answers as the one model it has.
  const keyChoice = observerKeyChoice(syncedSchedule);
  const keyFits = !!key && !printsWithHouse && !picked && (!keyChoice || apiRoot(keyChoice.url) === apiRoot(key.url));
  // A past edition, read in the paper's place: its day is in the URL, so the browser's
  // Back returns to today and the link can be passed around the app.
  const [, navigate] = useLocation();
  const askedDay = dayParam(useSearch());
  const asked = askedDay && askedDay !== today?.day ? askedDay : null;
  const opened = asked ? (past.find((e) => e.day === asked) ?? null) : null;
  // With no paper today the newest earlier one is the page, said to be that day's: a reader
  // arriving before the morning's print reads a paper, not a form.
  const latest = !asked && !today ? (past[0] ?? null) : null;
  // Whether the bar's way back to today can step back in history (the reader left today
  // here, so one entry was added) or must replace a link that was opened directly. Moving
  // between past days replaces, so Back is always one step from any of them.
  const pushedPast = useRef(false);
  const openPast = (edition: Edition<Printed>) => {
    pushedPast.current = !asked || pushedPast.current;
    navigate(`${FRONT_PAGE}?day=${edition.day}`, { replace: !!asked });
  };
  const backToToday = () => {
    if (pushedPast.current) {
      pushedPast.current = false;
      stepBack();
    } else navigate(FRONT_PAGE, { replace: true });
  };
  useEditionHtml(today?.from === "site" ? today.entry : undefined, sites, fetched, setFetched, missed, setMissed);
  const earlier = opened ?? latest;
  useEditionHtml(earlier?.from === "site" ? earlier.entry : undefined, sites, fetched, setFetched, missed, setMissed);
  // An edition this device printed and kept whole: the site's copy of it leaves out what the
  // reader keeps private, and here they read all of it. Another published since is not it.
  const [kept] = useState<Printed[]>(() => (pubkey ? readWhole(pubkey) : []));
  const wholeOf = (entry: EditionEntry) =>
    entry.printedAt !== undefined ? kept.find((p) => Math.floor(p.printedAt / 1000) === entry.printedAt) : undefined;
  const paperOf = (e: Edition<Printed>): Printed =>
    e.from === "session" ? e.paper : (wholeOf(e.entry) ?? fromEntry(e.entry, fetched[e.entry.sha256] ?? ""));
  // No servers to ask is not an answer: nothing is remembered, so a later load can try.
  // Only once the servers are final is a miss a failure; until then it is loading.
  const failedOf = (e: Edition<Printed>) =>
    e.from === "site" &&
    !wholeOf(e.entry) &&
    fetched[e.entry.sha256] === undefined &&
    !!sites?.settled &&
    (sites.servers.length === 0 || missed[e.entry.sha256] === serversKeyOf(sites));
  const shown = today ? paperOf(today) : null;
  // The edition on the page: the asked past one, else today's, else the latest.
  const viewing: Edition<Printed> | null = asked ? opened : (today ?? latest);
  const viewed = viewing ? paperOf(viewing) : null;
  // An asked day the site doesn't hold (once it has answered): said in the paper's place.
  const askedMissing = !!asked && !opened && site !== null;
  // The "Your paper" panel: beside the paper on a wide screen, a sheet from the bottom on a
  // narrow one. Null until the page knows enough to say how it starts, or the reader says;
  // from then on it is the reader's, and never opens or shuts by itself.
  const narrow = useIsMobile(PANEL_BESIDE);
  const [panel, setPanel] = useState<boolean | null>(null);
  const [barOpen, setBarOpen] = useState<BarOpen>(null);
  const panelId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const printRef = useRef<HTMLButtonElement>(null);
  // The bar's "Print today's", when Print can't start from there: the panel, and Print in it, wherever the reader was. Focus
  // goes to Print, or to the panel while Print is off (setup, a list still loading) and
  // can't take it. The sheet isn't in the page until after it opens, and takes its focus
  // then (`onOpenAutoFocus`), so the wish is held until one of the two has served it.
  const printWanted = useRef(false);
  const [printAsked, setPrintAsked] = useState(0);
  const focusPanel = (print: boolean) => {
    const press = printRef.current;
    (print && press && !press.disabled ? press : panelRef.current)?.focus();
  };
  // One of the panel's settings may be open on a screen of its own, with changes not saved: it is
  // asked before it goes, for the list and Print or for the panel itself.
  const settingsRef = useRef<SettingsHandle<SettingId>>(null);
  const [unsaved, setUnsaved] = useState(false);
  const leaveSettings = (then: () => void) => (settingsRef.current ? settingsRef.current.leave(then) : then());
  const shutPanel = () => leaveSettings(() => setPanel(false));
  // Pressing for the panel is asking for what is in it: an account locked here is unlocked on the
  // way, once for the settings and the AI key both, and a signer that didn't answer is asked again.
  const openPanel = () => {
    setPanel(true);
    if (scheduleState.status === "locked" || scheduleState.status === "failed") scheduleState.reveal();
    if (keys.status === "locked") keys.reveal();
  };
  const askPrint = () =>
    leaveSettings(() => {
      settingsRef.current?.home();
      printWanted.current = true;
      openPanel();
      setPrintAsked((n) => n + 1);
    });
  useEffect(() => {
    if (!printWanted.current || !panelRef.current) return;
    printWanted.current = false;
    focusPanel(true);
  }, [printAsked]);
  // The reader's papers, newest first: today's when there is one, then the earlier ones.
  const tabs = editionTabs(
    past.map((e) => ({ at: editionAt(e), timed: e.printedAt !== undefined })),
    when.now,
    when.zone,
    !!today,
  );
  const leadOf = (edition: Edition<Printed>) => {
    const code = edition.from === "site" ? edition.entry.code : edition.paper.code;
    return editionHeadline(edition) ?? (code ? `Edition No. ${code}` : null);
  };
  const papers: StandPaper[] = [
    ...(today
      ? [
          {
            day: TODAY,
            label: "Today",
            date: editionDate(when.now, when.now, when.zone),
            near: true,
            lead: leadOf(today),
          },
        ]
      : []),
    ...past.map((edition, i) => ({
      day: edition.day,
      label: tabs[i].label,
      date: editionDate(editionAt(edition), when.now, when.zone),
      near: editionIsNear(editionAt(edition), when.now, when.zone),
      lead: leadOf(edition),
    })),
  ];
  const openPaper = (day: string) => {
    if (day === TODAY) return backToToday();
    const edition = past.find((e) => e.day === day);
    if (edition) openPast(edition);
  };

  const displayName = user?.displayName ?? "";

  const models = useKeyModels(key, printsWithHouse && house.status === "ready" ? house.model : null);
  // The model is one provider's: when the key changes, the last provider's choice is
  // not sent to the new one while its list loads. The schedule's `model` (one choice for
  // every app) comes first, when it is for this key's endpoint; then what this browser
  // last used there; then the endpoint's first.
  const scheduledModel = keyFits ? observerModel(syncedSchedule) : null;
  const model = useMemo(
    () =>
      !key || models.status === "loading"
        ? ""
        : (scheduledModel ?? modelFor(models, pubkey && !printsWithHouse ? readModel(pubkey, key.url) : null)),
    // `here`: one just remembered on this device, which the schedule didn't take.
    [key, models, scheduledModel, pubkey, printsWithHouse, here], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // The writing effort: the schedule's `effort` (one choice for every app, the Assistant included).
  const effort = here?.effort ?? observerEffort(syncedSchedule);

  // Brainstorm AI prints here while the schedule names one of the reader's keys.
  const scheduleOwnKey =
    FEATURES.observerFallback && !!syncedSchedule && !!observerKeyChoice(syncedSchedule) && !namesHouse(syncedSchedule);
  /**
   * Brainstorm AI as the schedule's writer too (its `key` is HOUSE_KEY_URL, its `model` goes), so
   * every app and the Assistant print with it, where the Observer service can write with it.
   */
  const scheduleHouse = () => edits.save((d) => withObserverModel(withHouseKey(d), null));
  /**
   * Who writes the paper, in one signature. A choice the schedule didn't take holds on this
   * device all the same, which is said; one the reader wouldn't sign is no choice.
   */
  const saveWriter = async (next: WriterChoice): Promise<Saved> => {
    const heldHere = (outcome: Saved): Saved =>
      outcome.ok || outcome.error === null ? outcome : { ...outcome, here: true };
    if (next.who === "house") {
      // A schedule not made yet isn't made for it.
      const outcome =
        FEATURES.observerFallback && syncedSchedule && !namesHouse(syncedSchedule) ? await scheduleHouse() : SAVED;
      if (!outcome.ok && outcome.error === null) return outcome;
      setWriterHere(null);
      nameHouse(true);
      return heldHere(outcome);
    }
    const mine = next.key;
    if (!mine) return { ok: false, error: "Add an AI key first." };
    const change = (d: TaskTags) => {
      const task = readTask(d);
      const was = pickObserverKey(task, allKeys);
      const choice = observerKeyChoice(task);
      const elsewhere = !!choice && apiRoot(choice.url) !== apiRoot(mine.url);
      let out = d;
      if (!was || !sameKey(was, mine) || elsewhere) out = withObserverKey(out, mine);
      // Another endpoint's model doesn't apply to this one: its default (or what this
      // browser last used there) does.
      if (next.model) out = withObserverModel(out, next.model);
      else if (!was || elsewhere || apiRoot(was.url) !== apiRoot(mine.url)) out = withObserverModel(out, null);
      return withObserverEffort(out, next.effort);
    };
    // Going back to the key the schedule names already changes nothing in it.
    const held = scheduleDoc ?? emptyObserverSchedule();
    const outcome =
      writerHere || JSON.stringify(change(held)) !== JSON.stringify(held) ? await edits.save(change) : SAVED;
    if (!outcome.ok && outcome.error === null) return outcome;
    if (pubkey && next.model) writeModel(pubkey, mine.url, next.model);
    nameHouse(false);
    setWriterHere(outcome.ok ? null : { eventId: scheduleEventId, key: mine, effort: next.effort });
    return heldHere(outcome);
  };

  // What the paper carries, and what it is called and wears: plain tags on the schedule that a
  // print made here reads (lib/frontPage/readerSettings).
  const contents = useMemo(() => contentsOf(scheduleDoc), [scheduleDoc]);
  const dress = useMemo(() => dressOf(scheduleDoc), [scheduleDoc]);
  const keptPrivate = useMemo(() => (scheduleDoc ? privateSections(scheduleDoc) : null), [scheduleDoc]);
  // What a look is previewed on: the paper on the page, else the newest there is.
  const newestPaper = viewed?.html || (latest ? paperOf(latest).html : "");
  const lookPaper = useMemo(
    () => (newestPaper && keptPrivate ? { html: newestPaper, keptPrivate } : null),
    [newestPaper, keptPrivate],
  );
  // The paper here wears the look it is published in. A locked schedule can't say which: the last
  // this device knew stands in for it, and failing that the paper's own (PaperFrame).
  const scheduledLook = scheduleDoc ? dress.look : null;
  useEffect(() => {
    if (pubkey && scheduledLook) rememberLook(pubkey, scheduledLook);
  }, [pubkey, scheduledLook]);
  const paperLook = scheduledLook ?? (pubkey ? rememberedLook(pubkey) : null);

  /**
   * Who can read the papers printed here, and what is left out of the copy they read, in one
   * signature. Read by the print job when a paper is ready, not when Print was pressed: turning
   * publishing off while the paper is being written keeps that paper private.
   */
  const publishUnsaved = useRef(false);
  const saveReaders = async ({ anyone, leftOut }: ReadersChoice): Promise<Saved> => {
    if (!pubkey) return { ok: false, error: null };
    // Against what the screen showed: with no schedule, what it starts with is no choice to make one for.
    const shown = keptPrivate ?? NO_SCHEDULE_PRIVATE;
    const sections = leftOut && JSON.stringify(leftOut) !== JSON.stringify(shown) ? leftOut : null;
    const withSections = (d: TaskTags) => (sections ? withPrivateSections(d, sections) : d);
    if (anyone === publish && !publishUnsaved.current) return edits.save(withSections);
    // In force here at once, whatever the schedule's write comes to.
    const saving = edits.save(withSections, {
      write: (edit) => writePublish(pubkey, anyone, { also: edit, create: !!sections }),
    });
    setPublishTurned((n) => n + 1);
    if (!anyone) declinePublish(pubkey);
    const outcome = await saving;
    publishUnsaved.current = !outcome.ok;
    if (outcome.ok) return outcome;
    const error = outcome.error ?? "you didn't approve it, so it isn't saved for your other devices.";
    return sections
      ? { ok: false, error: `${error} Who can read your papers has changed on this device only.` }
      : { ok: false, error, here: true };
  };

  // The first-run questions' one edit: every answer, in one signature (lib/frontPage/firstRun).
  const foundPaper = async (answers: FirstRunAnswers): Promise<FoundOutcome> => {
    if (!pubkey) return { ok: false };
    const at = {
      assistant: mywot.taPubkey ?? null,
      zone: browserTimeZone(),
      now: Date.now(),
      noticeSeen: observerNoticeSeen(pubkey),
    };
    const outcome = await edits.save((d) => withFirstRunAnswers(d, answers, at));
    if (outcome.ok) markFirstRunSeen(pubkey);
    return outcome;
  };

  // The picked model's Routstr prices, for the estimate and the balance check.
  const routstrModel = (models.status === "listed" && models.routstr?.get(model)) || null;
  // Brainstorm AI is no Routstr node: nothing is asked of it as one.
  const scheduleKeyNote = (
    <RoutstrPrintNote entry={printsWithHouse ? null : key} model={routstrModel} variant="schedule" effort={effort} />
  );

  const print = (from: "panel" | "bar" = "panel") => {
    if (!key || !pubkey || !model) return;
    // The sheet would cover the progress: it steps aside.
    if (narrow) setPanel(false);
    // What it is doing, and what leaving does, are said once as it starts; the open panel says it itself.
    if (viewed && (narrow || from === "bar")) setBarOpen("action");
    startPrint({
      pubkey,
      key,
      model,
      readerName,
      displayName,
      effort,
      limits: (models.status === "listed" && models.limits.get(model)) || null,
      zone: syncedSchedule?.tz ?? null,
      history: {
        site: site?.editions ?? [],
        runnerSite: runnerShown?.editions ?? [],
        servers: sites?.servers ?? [],
      },
    });
  };

  // The gate said yes and the relay said not yet: ask the gate again, so the row follows
  // its next answer instead of staying in progress until the next print.
  const turnedAwayAt = run.state === "pending" ? run.at : null;
  useEffect(() => {
    if (turnedAwayAt !== null && pubkey) void queryClient.invalidateQueries({ queryKey: ["search-observer", pubkey] });
  }, [turnedAwayAt, pubkey, queryClient]);

  // What stands between the reader and a paper: both needs, each on its own row.
  const keyStep: KeyStep =
    keys.status === "locked"
      ? { state: "locked" }
      : keys.status === "failed"
        ? { state: "failed" }
        : key
          ? { state: "done", provider: printsWithHouse ? HOUSE_NAME : providerName(key.url), house: printsWithHouse }
          : { state: "todo" };
  // `hasMywot` is the assistant the server mints at sign-in, so it says nothing about
  // scores: the scoring status says whether a calculation is running, failed or never ran.
  // The ranking is there once the search relay answers through the assistant.
  const scoringStatus = useScoringStatus();
  const scoring = scoringStatus.status;
  // Search ranks through the provider the reader's kind 10040 names: with none naming
  // Brainstorm, published scores never reach the paper, so "almost ready" would wait forever.
  const provider = useTrustProviderStatus(pubkey, mywot.taPubkey).data;
  const activated = provider === undefined || provider === "unknown" ? undefined : provider === "brainstorm";
  const ranked = isSearchObserver && canUseMywot;
  // A print the relay turned away says the ranking isn't there yet, whatever the gate
  // answered then; the gate's next answer (asked again on the spot) stands over it.
  const turnedAway = run.state === "pending" && !run.settled && observerCheckedAt <= run.at;
  const wotStep = wotStepOf({ hasAssistant: hasMywot, ranked: ranked && !turnedAway, scoring, activated });
  useEffect(() => {
    if (run.state === "pending" && !run.settled && !turnedAway && pubkey) settlePending(pubkey);
  }, [run, turnedAway, pubkey]);
  const checking =
    keys.status === "loading" ||
    // A reader with no key of their own waits on whether Brainstorm AI will print for them.
    (noOwnKey && house.status === "checking") ||
    (!mywot.known && mywot.isLoading) ||
    // The scoring status decides the row only while search doesn't rank yet.
    (hasMywot && !ranked && scoringStatus.isLoading);
  const blocker = checking ? "checking" : keyStep.state !== "done" || wotStep.state !== "done" ? "setup" : null;
  // Whether the reader has papers already: unknown until the site has answered (or a paper
  // was printed here), and unknown is never read as "none".
  const hasEditions = (site?.editions.length ?? 0) > 0 || page ? true : site ? false : null;
  const setupShown = blocker === "setup";
  // How the panel starts: open beside the paper when there is something to do in it (setup
  // unfinished, or no paper today), shut over today's paper, and shut on a narrow screen.
  // Unknown while setup or either site is: a silence is never read as "no paper today".
  const sitesKnown = site !== null && (!runner || runnerSite?.status !== "checking");
  const panelStart = narrow ? false : setupShown ? true : checking || !sitesKnown ? null : !today;
  useEffect(() => {
    if (panelStart !== null) setPanel((p) => p ?? panelStart);
  }, [panelStart]);
  const panelOpen = panel ?? panelStart ?? false;

  // The mornings are the Assistant's, and Print still prints here. Who prints is public in the
  // schedule, so this is known while its time is still locked.
  const byAssistant = named !== null && named === mywot.taPubkey && (syncedSchedule?.enabled ?? true);
  const morning = useMorningPaper(scheduleState, syncedSchedule, mywot.taPubkey ?? null, scheduleSites);
  // Whose site the links lead to: the one the newest paper is on. An Assistant prints on its
  // own site, so the reader's own address there would be an older paper, or none at all.
  const newestByRunner = mergeSiteEditions(site?.editions ?? [], runnerShown?.editions ?? [])[0]?.byRunner;
  const observerLinks =
    runner && newestByRunner ? runner : site?.exists || publishState.state === "published" ? pubkey : null;
  const busy = run.state === "running";

  // This tab's paper for today that never reached the site (the tab was reloaded before it
  // was published, or the reader said Not now): offered again while publishing is on.
  const unpublished =
    !!pubkey &&
    publish &&
    today?.from === "session" &&
    !today.paper.published &&
    run.state !== "running" &&
    publishState.state === "idle" &&
    !site?.editions.some((e) => e.printedAt === today.printedAt);
  // "On your Observer", said for a moment once a publish goes through, and not on every visit after.
  const justPublished = useJustPublished(publishState.state);
  const access = scheduleState.status;
  const closed = access === "locked" || access === "failed";
  const readable = access === "ready" || access === "none";
  const waiting = access === "loading";
  const again = blocker === null && readable && model ? () => print("bar") : askPrint;
  // The one thing there is to do about the reader's paper, or that is being done. What concerns
  // today's paper is said beside today's alone: by an older one it would seem to be that one's.
  const onToday = !!today && viewing === today;
  const publishAgain = () => {
    setBarOpen(null);
    if (page && pubkey) offerPublish(pubkey, page, displayName);
  };
  const action = ((): BarAction | null => {
    if (run.state === "running") {
      return {
        kind: "printing",
        label: "Printing…",
        state: "busy",
        details: {
          title: "Printing today's paper",
          body: <Progress progress={job!.progress} onCancel={cancelPrint} />,
        },
      };
    }
    if (onToday && publishState.state === "confirm" && pubkey) {
      return {
        kind: "ask",
        label: "Publish",
        state: "do",
        icon: Globe,
        details: {
          title: "Publish to your public Observer?",
          quiet: true,
          body: (
            <ObserverNotice
              pubkey={pubkey}
              onPublish={() => confirmPublish(pubkey, displayName)}
              onNotNow={() => {
                setBarOpen(null);
                declinePublish(pubkey);
              }}
            />
          ),
        },
      };
    }
    if (run.state === "error" || run.state === "refused") {
      return {
        kind: "not-printed",
        label: "Try again",
        says: "today's paper didn't print",
        state: "trouble",
        details: {
          title: "No paper today",
          body: (
            <div className="space-y-4">
              {run.state === "error" ? (
                <Alert variant="destructive" data-testid="front-page-error">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertTitle>It didn't print</AlertTitle>
                  <AlertDescription>{run.message}</AlertDescription>
                </Alert>
              ) : (
                <Refused violations={run.violations} changes={run.changes} />
              )}
              <Button className="w-full" onClick={again} data-testid="front-page-try-again">
                Print again
              </Button>
            </div>
          ),
        },
      };
    }
    if (run.state === "pending" && pubkey) {
      return {
        kind: run.settled ? "ready-now" : "turned-away",
        label: run.settled ? "Print today's" : "Not printed",
        state: run.settled ? "do" : "trouble",
        details: {
          title: run.settled ? "Your ranking is ready now" : "Not printed yet",
          body: <TurnedAway settled={!!run.settled} onPrint={again} onDismiss={() => dismissPending(pubkey)} />,
        },
      };
    }
    if (onToday && publishState.state === "publishing") {
      return { kind: "publishing", label: "Publishing…", state: "busy" };
    }
    if (onToday && publishState.state === "failed") {
      const noServer = publishState.reason === "no-servers";
      return {
        kind: "not-published",
        label: noServer ? "Not published" : "Try again",
        says: noServer ? undefined : "today's paper isn't on your Observer",
        state: "trouble",
        details: {
          title: "Not on your Observer",
          body: (
            <div className="space-y-4 text-sm" data-testid="front-page-publish-status">
              <p className="text-foreground">
                {noServer ? "Your Observer needs a file server to keep your papers on." : publishState.message}
              </p>
              <p className="text-muted-foreground">Your paper is saved on this device.</p>
              {noServer ? (
                <Button asChild className="w-full">
                  <Link href={FILE_SERVERS_SETTINGS} data-testid="front-page-publish-add-server">
                    Add a Blossom server
                  </Link>
                </Button>
              ) : (
                <Button className="w-full" onClick={publishAgain} data-testid="front-page-publish-retry">
                  Try again
                </Button>
              )}
            </div>
          ),
        },
      };
    }
    if (onToday && unpublished) {
      return {
        kind: "unpublished",
        label: "Publish",
        says: "today's paper isn't on your Observer yet",
        state: "do",
        icon: Globe,
        onPress: publishAgain,
      };
    }
    if (onToday && justPublished) return { kind: "published", label: "Published", state: "done" };
    // Beside the open panel it would be a second Print.
    if (!today && sitesKnown && !checking && !(panelOpen && !narrow)) {
      return { kind: "print", label: "Print today's", state: "do", icon: Printer, onPress: again };
    }
    return null;
  })();
  const actionKind = action?.kind ?? null;
  // The first publish is a question, so it is asked, and not left behind a button. What is open of
  // an action that is over goes with it.
  const hasDetails = !!action?.details;
  useEffect(() => {
    if (actionKind === "ask") setBarOpen("action");
  }, [actionKind]);
  useEffect(() => {
    if (!hasDetails) setBarOpen((held) => (held === "action" ? null : held));
  }, [hasDetails]);

  const setupCard = setupShown && (
    <SetupChecklist keyStep={keyStep} wot={wotStep} hasEditions={hasEditions} onUnlock={keys.reveal} />
  );
  const checkingLine = blocker === "checking" && (
    <div className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="front-page-checking">
      <Loader2 className="h-4 w-4 animate-spin" /> Checking…
    </div>
  );
  // The panel's contents, the same beside the paper and in the sheet: where today's paper stands,
  // Print, and a row for each setting. A print reads the paper's settings from the schedule this
  // session has open (services/printJob) and prints without them when it isn't.
  const { saving } = edits;
  const settings: Setting<SettingId>[] = !pubkey
    ? []
    : [
        {
          id: "morning",
          title: morningTitle(morning),
          says: morningSays(morning),
          trouble: <MorningTrouble paper={morning} />,
          icon: AlarmClock,
          waiting,
          screen: (place) => (
            <MorningScreen
              paper={morning}
              edits={edits}
              reader={pubkey}
              assistant={mywot.taPubkey ?? null}
              sites={scheduleSites}
              keyNote={scheduleKeyNote}
              place={place}
            />
          ),
        },
        {
          id: "writer",
          title: "Who writes it",
          says: writerSays({ house: printsWithHouse, hasKey: !!key, ownKeys: keys.status, model }),
          trouble: printsWithHouse ? (
            <PlanLimit row />
          ) : (
            key && models.status === "unlisted" && !model && <RowTrouble>Choose a model to print</RowTrouble>
          ),
          icon: Pencil,
          waiting: waiting || keys.status === "loading" || (noOwnKey && house.status === "checking"),
          screen: (place) => (
            <WriterScreen
              reader={pubkey}
              who={!key ? null : printsWithHouse ? "house" : "own"}
              ownKey={ownKey ?? pickObserverKey(syncedSchedule, allKeys) ?? allKeys[0] ?? null}
              keys={allKeys}
              ownKeys={keys.status === "unreadable" ? "none" : keys.status}
              onOpenKeys={keys.reveal}
              house={house.status === "ready"}
              models={models}
              model={model}
              namedFor={(k) => {
                const choice = observerKeyChoice(syncedSchedule);
                return choice && apiRoot(choice.url) === apiRoot(k.url) ? observerModel(syncedSchedule) : null;
              }}
              effort={effort}
              morningsApart={printsWithHouse && scheduleOwnKey && !!syncedSchedule?.enabled}
              onHouseMornings={scheduleHouse}
              saving={saving}
              onSave={saveWriter}
              place={place}
            />
          ),
        },
        {
          id: "inside",
          title: "What's in it",
          says: contentsSay(contents),
          icon: Newspaper,
          waiting,
          screen: (place) => (
            <InsideScreen
              contents={contents}
              reader={pubkey}
              byAssistant={byAssistant}
              published={publish}
              saving={saving}
              onSave={(next) => edits.save((d) => withContents(d, next))}
              place={place}
            />
          ),
        },
        {
          id: "name",
          title: "Name and look",
          says: dressSays(dress),
          icon: Palette,
          waiting,
          screen: (place) => (
            <NameScreen
              dress={dress}
              paper={lookPaper}
              byAssistant={byAssistant}
              saving={saving}
              onSave={(next) => edits.save((d) => withDress(d, next))}
              place={place}
            />
          ),
        },
        {
          id: "readers",
          title: "Who can read it",
          says: readersSay(publish, byAssistant),
          icon: Eye,
          waiting,
          screen: (place) => (
            <ReadersScreen
              // With no schedule yet, what one starts with.
              choice={{ anyone: publish, leftOut: readable ? (keptPrivate ?? NO_SCHEDULE_PRIVATE) : null }}
              byAssistant={byAssistant}
              saving={saving}
              onSave={saveReaders}
              links={observerLinks && <ObserverLinks pubkey={observerLinks} all />}
              place={place}
            />
          ),
        },
      ];
  // Closed, only the choice this device holds itself can be shown.
  const shownSettings = readable || waiting ? settings : settings.filter((s) => s.id === "readers");
  const statusKnown = today || sitesKnown;
  const panelBody = (
    <div className="flex flex-1 flex-col" onClickCapture={swallowStrayClick}>
      <SettingsList
        settings={shownSettings}
        handle={settingsRef}
        onUnsaved={setUnsaved}
        above={
          <>
            {/* What stands between the reader and a paper leads, while anything does. */}
            {setupCard}
            {checkingLine}
            {blocker === null && statusKnown && (
              <PaperStatus
                printed={today ? { at: today.printedAt } : null}
                busy={busy}
                missed={missedSays(morning)}
                next={byAssistant ? assistantPrintsNext(syncedSchedule, now) : null}
                // Offered where it does something: from another day it goes to today's, and in the
                // sheet it uncovers the paper.
                onOpen={asked ? backToToday : narrow ? shutPanel : undefined}
              />
            )}
            {closed && !busy ? (
              <LockedSettings
                failed={access === "failed"}
                printRef={printRef}
                onOpen={scheduleState.reveal}
                onPrint={blocker === null && model ? () => print() : undefined}
              />
            ) : (
              blocker === null && (
                <PrintButton
                  busy={busy}
                  opening={waiting}
                  canPrint={!!model}
                  again={!!shown}
                  printRef={printRef}
                  onPrint={() => print()}
                />
              )
            )}
            {observerLinks && <ObserverLinks pubkey={observerLinks} />}
          </>
        }
        below={
          <>
            {access === "unreadable" && (
              <p className="text-sm text-muted-foreground" data-testid="front-page-settings-unreadable">
                This account can't open your paper's settings, so they can't be changed here.
              </p>
            )}
            {/* The private tags are written to the printer the schedule names, else to the reader
                alone (lib/scheduledTasks `privateTagsPeer`). */}
            <p className="flex items-start gap-2 text-xs text-muted-foreground" data-testid="front-page-privacy">
              <Lock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
              <span>
                These settings are encrypted.{" "}
                {!named
                  ? "Only you can read them."
                  : named === mywot.taPubkey
                    ? "Only you and your Assistant can read them."
                    : "Only you and the key named to print it can read them."}
              </span>
            </p>
            {edits.heldOn && (
              <p className="text-xs text-muted-foreground" data-testid="front-page-relays-note">
                Saved to {edits.heldOn.held} of your {edits.heldOn.total} write relays. {edits.heldOn.refusing.length}{" "}
                of them {edits.heldOn.refusing.length === 1 ? "doesn't" : "don't"} take this kind of event:{" "}
                {edits.heldOn.refusing.map(relayHost).join(", ")}.
              </p>
            )}
          </>
        }
      />
    </div>
  );

  // The bars over the paper step aside while it is read, and come back for whatever is new in them.
  const reading = useReadingBars({ reading: !!viewed?.html, held: barOpen !== null || (narrow && panelOpen) });
  const showBars = reading.show;
  const onPage = viewing ? `${viewing.day}-${viewed?.code}-${viewed?.printedAt}` : null;
  useEffect(() => showBars(), [showBars, onPage, actionKind]);
  // This paper's own address on the Observer it is published to, so what is sent is what is read:
  // the site's front page is another paper tomorrow.
  const viewedEntry =
    viewing?.from === "site"
      ? viewing.entry
      : viewing && site?.editions.find((e) => e.printedAt !== undefined && e.printedAt === viewing.printedAt);
  const siteOf = viewing?.from === "site" && viewing.byRunner ? runner : pubkey;
  const viewedLink = viewedEntry && siteOf ? `${observerUrl(siteOf)}${editionPath(viewedEntry.day)}` : null;

  // Said once both sites have answered: a silence is never read as "none".
  const noPapers = hasEditions === false && (!runner || !!runnerShown?.settled);

  // The first-run questions, for a reader with no schedule and no paper, once: asked in
  // place of the page, and held until they are answered or left, since founding makes the
  // schedule whose absence opened them.
  const newReader =
    !!pubkey && scheduleState.status === "none" && noPapers && !asked && run.state === "idle" && !firstRunSeen(pubkey);
  const [firstRun, setFirstRun] = useState<string | null>(null);
  useEffect(() => {
    if (newReader && pubkey) setFirstRun((held) => held ?? pubkey);
  }, [newReader, pubkey]);
  const inFirstRun = !!pubkey && firstRun === pubkey;
  const leaveFirstRun = () => {
    if (pubkey) markFirstRunSeen(pubkey);
    setFirstRun(null);
  };

  if (inFirstRun && pubkey) {
    return (
      <div className="flex min-h-[calc(100dvh-var(--bs-bottom-chrome,0px))] flex-col bg-background">
        {user && <AppHeader user={user} onLogout={() => logout()} />}
        <main className="flex flex-1 flex-col" data-testid="front-page-first-run-view">
          <FirstRun
            reader={pubkey}
            assistant={mywot.taPubkey ?? null}
            onFound={foundPaper}
            onSkip={leaveFirstRun}
            onDone={leaveFirstRun}
          />
        </main>
      </div>
    );
  }

  return (
    <TooltipProvider delayDuration={300}>
      {/* One page in every state, and it reads like a reader: the paper has the whole window and
          scrolls inside its own frame, the bars lie over its two ends and step aside while it is
          read (hooks/useReadingBars), and the panel stands beside it. What changes is which
          edition is in the frame. */}
      <div
        ref={reading.root}
        className="relative flex h-[calc(100dvh-var(--bs-bottom-chrome,0px))] flex-col bg-background"
        data-testid="front-page-view"
        data-reading={reading.away}
      >
        {/* The page is all paper and panel, with no corner to spare for a floating button: it
            stood over the text wherever the reader scrolled. It is given a place in the header. */}
        <div
          ref={reading.header}
          className={cn("relative z-40 shrink-0 bg-background", SLIDE)}
          style={slid(reading.up)}
          // The Tab key gets to it while it is away: it comes back.
          onFocusCapture={showBars}
        >
          {user && <AppHeader user={user} onLogout={() => logout()} cornerDock />}
        </div>
        <main
          className="flex min-h-0 flex-1 flex-col"
          data-testid={
            asked || (viewing && viewing !== today)
              ? "front-page-past-view"
              : viewing
                ? "front-page-today"
                : "front-page-no-paper"
          }
          data-day={viewing?.day}
        >
          <div
            ref={reading.bar}
            className={cn("relative z-30 shrink-0 border-b border-border bg-background", SLIDE)}
            style={slid(reading.up)}
            onFocusCapture={showBars}
          >
            <PaperBar
              narrow={narrow}
              title={
                viewed
                  ? editionFullDate(viewed.printedAt, when.zone)
                  : askedMissing && asked
                    ? editionFullDate(Date.parse(`${asked}T12:00:00Z`), when.zone)
                    : "The Observer"
              }
              papers={papers}
              current={asked ?? latest?.day ?? TODAY}
              onPick={openPaper}
              // With no paper on the page there is room to say it there.
              action={viewed || !action?.details ? action : null}
              link={viewedLink}
              onDownload={viewed?.html ? () => download(viewed) : null}
              about={viewed && <AboutEdition page={pubkey ? withFacts(pubkey, viewed) : viewed} zone={when.zone} />}
              open={barOpen}
              onOpen={setBarOpen}
              panelOpen={panelOpen}
              panelId={panelId}
              onTogglePanel={() => (panelOpen ? shutPanel() : openPanel())}
            />
          </div>
          {/* The one line read out as a print goes on: the step, never the clock or the log. */}
          {run.state === "running" && <PrintStatus progress={job!.progress} />}
          {viewed && viewing ? (
            <>
              {/* How much of it is read: on the bars' edge, and at the top of the screen once they are gone. */}
              <div
                className={cn("pointer-events-none absolute inset-x-0 top-0 z-30 h-0.5", SLIDE)}
                style={{ transform: `translateY(${Math.max(0, reading.bars - 2)}px)` }}
                aria-hidden="true"
              >
                <div
                  ref={reading.line}
                  className="h-full origin-left bg-brand-primary"
                  style={{ transform: "scaleX(0)" }}
                  data-testid="front-page-read"
                />
              </div>
              <div
                className="absolute inset-x-0 top-0 flex"
                style={{
                  right: panelOpen && !narrow ? PANEL_WIDTH : 0,
                  // Under the tab bar too, down into the room the body keeps for it.
                  bottom: "calc(-1 * var(--bs-bottom-chrome, 0px))",
                }}
              >
                <PaperFrame
                  key={onPage}
                  page={viewed}
                  zone={when.zone}
                  look={paperLook}
                  failed={failedOf(viewing)}
                  room={reading.room}
                  onTurn={reading.onTurn}
                  onRead={reading.onRead}
                />
              </div>
            </>
          ) : (
            <div
              className="flex min-h-0 flex-1 flex-col"
              style={{ marginRight: panelOpen && !narrow ? PANEL_WIDTH : 0 }}
            >
              {action?.details ? (
                <div className="relative min-h-0 flex-1 overflow-y-auto p-4">
                  <Card className="mx-auto w-full max-w-lg space-y-4 p-4 sm:mt-[8vh] sm:p-5">
                    <h2 className="font-display text-lg font-semibold text-foreground">{action.details.title}</h2>
                    {action.details.body}
                  </Card>
                </div>
              ) : asked ? (
                <div className="grid min-h-0 flex-1 place-items-center bg-background p-4 text-sm text-muted-foreground">
                  {askedMissing ? (
                    <span data-testid="front-page-day-missing">There's no edition for that day.</span>
                  ) : (
                    <Loader2 className="h-5 w-5 animate-spin text-slate-400" data-testid="front-page-frame-loading" />
                  )}
                </div>
              ) : (
                <NoPaper founded={noPapers} />
              )}
            </div>
          )}
          {panelOpen && !narrow && (
            <aside
              ref={panelRef}
              id={panelId}
              tabIndex={-1}
              aria-label="Your paper"
              // It gains the height the header gives up. A part that scrolls is positioned, here and
              // below: text for a screen reader alone would be laid out against the page, and the
              // page scroll on past it.
              className="absolute bottom-0 right-0 z-10 flex flex-col overflow-y-auto border-l border-border bg-card outline-none transition-[top] duration-200 ease-out motion-reduce:transition-none"
              style={{ width: PANEL_WIDTH, top: reading.bars }}
              data-testid="front-page-panel"
            >
              {panelBody}
            </aside>
          )}
        </main>
      </div>
      {/* With no room beside the paper, the same panel is a sheet from the bottom: pulled
          down, pressed away or shut with Escape, and the paper keeps the screen behind it. */}
      {narrow && (
        <Drawer
          open={panelOpen}
          onOpenChange={(open) => (open ? openPanel() : shutPanel())}
          // Pulled down it would be gone before it could ask: with changes not saved it stays.
          dismissible={!unsaved}
          shouldScaleBackground={false}
        >
          <DrawerContent
            ref={panelRef}
            id={panelId}
            aria-describedby={undefined}
            className="bg-card pb-[env(safe-area-inset-bottom)] outline-none"
            onEscapeKeyDown={unsaved ? shutPanel : undefined}
            onPointerDownOutside={unsaved ? shutPanel : undefined}
            // Into the sheet, not left behind it; never a field, which would raise a keyboard.
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              focusPanel(printWanted.current);
              printWanted.current = false;
            }}
            data-testid="front-page-panel"
          >
            <DrawerTitle className="sr-only">Your paper</DrawerTitle>
            {/* A tablet's sheet is as wide as the screen: the controls keep a phone's measure. */}
            <div className="relative mt-2 flex max-h-[80dvh] flex-col overflow-y-auto">
              <div className="mx-auto flex w-full max-w-lg flex-1 flex-col">{panelBody}</div>
            </div>
          </DrawerContent>
        </Drawer>
      )}
    </TooltipProvider>
  );
}

/** Below this the panel has no room beside the paper (Tailwind's lg). */
const PANEL_BESIDE = 1024;
const PANEL_WIDTH = 340;

const SLIDE = "transition-transform duration-200 ease-out motion-reduce:transition-none";
/** No transform at rest: one would hold what a bar opens over the whole screen inside the bar. */
const slid = (up: number) => (up > 0 ? { transform: `translateY(-${up}px)` } : undefined);

/** How long a publish that went through is said. */
const PUBLISHED_FOR_MS = 4_000;
/** True for a moment once a publish that was under way here goes through. */
function useJustPublished(state: PublishState["state"]): boolean {
  const [said, setSaid] = useState(false);
  const was = useRef(state);
  useEffect(() => {
    const before = was.current;
    was.current = state;
    if (state !== "published" || before === "published") return setSaid(false);
    setSaid(true);
    const timer = setTimeout(() => setSaid(false), PUBLISHED_FOR_MS);
    return () => clearTimeout(timer);
  }, [state]);
  return said;
}

/** As long as a double-click takes, and shorter than reading what just appeared. */
const UNLOCK_GUARD_MS = 600;

/**
 * Opening the settings puts other controls where its button was: Print, and the switch that turns
 * the mornings off. The second click of a double-click would land on them, so for a moment after the
 * schedule opens the panel takes no click.
 */
function useUnlockGuard(status: string): (e: React.MouseEvent) => void {
  const closed = useRef(false);
  const openedAt = useRef(0);
  useLayoutEffect(() => {
    if (closed.current && status === "ready") openedAt.current = Date.now();
    // Opening may pass through a load: it is still the same unlock.
    closed.current = status === "locked" || status === "failed" || (closed.current && status === "loading");
  }, [status]);
  return useCallback((e) => {
    if (Date.now() - openedAt.current >= UNLOCK_GUARD_MS) return;
    e.preventDefault();
    e.stopPropagation();
  }, []);
}

/** A relay as a reader names it: its host, without the scheme or a trailing slash. */
const relayHost = (url: string) => url.replace(/^wss?:\/\//i, "").replace(/\/+$/, "");

/**
 * The paper's place with no paper to put in it. A reader with none at all is told what
 * founds theirs, once both sites have said so; until then it only says where they are.
 * On the app's own ground, which is the paper's too (the look's --paper, in both themes).
 */
function NoPaper({ founded }: { founded: boolean }) {
  return (
    <div className="grid min-h-0 flex-1 place-items-center bg-background p-6 text-center">
      <div className="max-w-sm space-y-2">
        <h2 className="font-display text-2xl font-semibold tracking-tight text-foreground">The Observer</h2>
        <p className="text-sm text-muted-foreground">Today on Nostr, through your web of trust.</p>
        {founded && (
          <p className="pt-2 text-sm font-medium text-foreground" data-testid="front-page-empty">
            No papers yet. Yours is founded the day the first one prints.
          </p>
        )}
      </div>
    </div>
  );
}

/** The servers' names, as one key: what a miss is remembered against. */
const serversKeyOf = (site: SiteState | null) => site?.servers.join("\n") ?? "";

/**
 * Fetches a site edition's html once, into `fetched`. A miss is remembered with the server
 * list it was asked of (`missed`): the same list isn't asked again, a different one is.
 */
function useEditionHtml(
  entry: EditionEntry | undefined,
  site: SiteState | null,
  fetched: Record<string, string>,
  setFetched: React.Dispatch<React.SetStateAction<Record<string, string>>>,
  missed: Record<string, string>,
  setMissed: React.Dispatch<React.SetStateAction<Record<string, string>>>,
) {
  const sha = entry?.sha256;
  // Keyed on the servers' names, not the list's identity: every new site object (a store
  // update, a publish) is a new list, and the download it restarted had to begin again.
  const serversKey = serversKeyOf(site);
  const known = sha !== undefined && (fetched[sha] !== undefined || missed[sha] === serversKey);
  useEffect(() => {
    if (!sha || known || !serversKey) return;
    const controller = new AbortController();
    void fetchBlob(sha, serversKey.split("\n"), { signal: controller.signal })
      .catch(() => null)
      .then((html) => {
        if (controller.signal.aborted) return;
        if (html === null) setMissed((m) => ({ ...m, [sha]: serversKey }));
        else setFetched((m) => ({ ...m, [sha]: html }));
      });
    return () => controller.abort();
  }, [sha, known, serversKey, setFetched, setMissed]);
}

/**
 * The search relay turned the print away: it doesn't rank through the reader yet. Said until
 * the reader prints again or dismisses it, including once a later check says it ranks now.
 */
function TurnedAway({ settled, onPrint, onDismiss }: { settled: boolean; onPrint: () => void; onDismiss: () => void }) {
  return (
    <div className="space-y-4 text-sm" data-testid="front-page-turned-away" data-settled={settled}>
      <p className="text-foreground">
        {settled
          ? "Search now ranks through your web of trust. Print again for today's paper."
          : "Search isn't ranking through you yet, so today's paper didn't print. We'll check again, and you can print once it's ready."}
      </p>
      <div className="flex gap-2">
        <Button variant="outline" className="flex-1" onClick={onDismiss} data-testid="front-page-turned-away-dismiss">
          Dismiss
        </Button>
        {settled && (
          <Button className="flex-1" onClick={onPrint}>
            Print today's
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * Before the first publish, not after: the site is public, and this is where that's
 * turned off. Nothing is uploaded until the reader says Publish.
 */
function ObserverNotice({
  pubkey,
  onPublish,
  onNotNow,
}: {
  pubkey: string;
  onPublish: () => void;
  onNotNow: () => void;
}) {
  return (
    <div className="space-y-4" data-testid="front-page-observer-notice">
      <p className="text-sm text-muted-foreground">
        Anyone can read{" "}
        <a
          href={observerUrl(pubkey)}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-foreground underline underline-offset-2"
        >
          your public Observer
        </a>
        . To keep papers to yourself, choose “Only me” in Your paper, under “Who can read it”.
      </p>
      <div className="flex gap-2">
        <Button variant="outline" className="flex-1" onClick={onNotNow} data-testid="front-page-observer-notice-later">
          Not now
        </Button>
        <Button className="flex-1" onClick={onPublish} data-testid="front-page-observer-notice-ok">
          Publish
        </Button>
      </div>
    </div>
  );
}

/** When the page reads the time: now (ticking), and the zone today is a calendar day in. */
interface When {
  now: number;
  zone: string;
}

/** An edition's moment: when it was printed, else midday of the UTC day that names it. */
const editionAt = (edition: Edition<Printed>) =>
  edition.printedAt !== undefined ? edition.printedAt * 1000 : Date.parse(`${edition.day}T12:00:00Z`);

function editionHeadline(edition: Edition<Printed>): string | null {
  if (edition.from === "site") return edition.entry.headline?.trim() || null;
  return leadHeadline(edition.paper.html) || null;
}

/** "About this edition": what it drew on and how it was made (lib/frontPage/aboutEdition). */
function AboutEdition({ page, zone }: { page: Printed; zone: string }) {
  const groups = aboutEdition(page, zone);
  return (
    <div className="space-y-4">
      {groups.map(({ title, rows }) => (
        <section key={title}>
          <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">{title}</h3>
          <dl className="space-y-1.5 text-sm">
            {rows.map(({ label, value }) => (
              <div key={label} className="flex items-baseline justify-between gap-4">
                <dt className="shrink-0 text-muted-foreground">{label}</dt>
                <dd className="min-w-0 break-words text-right font-medium text-foreground">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <Changes changes={page.changes} />
    </div>
  );
}

/** What writes the paper, on its row. */
function writerSays({
  house,
  hasKey,
  ownKeys,
  model,
}: {
  house: boolean;
  hasKey: boolean;
  ownKeys: ReturnType<typeof useAgentKeys>["status"];
  model: string;
}): string {
  if (house) return `${HOUSE_NAME}, on your plan`;
  if (hasKey) return model ? `Your own AI: ${model}` : "Your own AI";
  if (ownKeys === "locked") return "Your AI key is locked";
  return ownKeys === "failed" ? "Your AI key didn't open" : "Nobody yet";
}

type KeyStep =
  /** `house`: Brainstorm AI prints, as the reader has no key of their own. */
  { state: "done"; provider: string; house: boolean } | { state: "todo" } | { state: "locked" } | { state: "failed" };

/**
 * What a first paper needs, both at once: the reader's AI key and their web of trust.
 * A done row stays a link, to change it; a to-do row carries the one action that
 * clears it. The web of trust says what it is waiting for (calculating, publishing, search
 * catching up), or what to do when nothing is coming: a calculation that never ran or failed.
 */
function SetupChecklist({
  keyStep,
  wot,
  hasEditions,
  onUnlock,
}: {
  keyStep: KeyStep;
  wot: WotStep;
  /**
   * The reader has papers already and removed a step: it isn't their first. Null while
   * that isn't known (the site not read yet, or not readable): the neutral title.
   */
  hasEditions: boolean | null;
  onUnlock: () => void;
}) {
  const title = hasEditions === false ? "Before your first paper" : "To print your paper";
  return (
    <Card className="p-4 sm:p-5" data-testid="front-page-setup">
      <SectionHeader variant="title" kicker={title} />
      <ul className="mt-3 divide-y divide-border" aria-label={title}>
        <SetupRow
          testId="front-page-setup-key"
          label={keyStep.state === "done" && keyStep.house ? "AI" : "AI key"}
          state={keyStep.state === "done" ? "done" : "todo"}
          dataState={keyStep.state}
          action={
            keyStep.state === "done" ? (
              <ChangeLink
                href={AI_SETTINGS}
                label={`${keyStep.house ? "AI" : "AI key"}: using ${keyStep.provider}. Change`}
                testId="front-page-setup-key-change"
              >
                Using {keyStep.provider}
              </ChangeLink>
            ) : keyStep.state === "locked" ? (
              <Button size="sm" onClick={onUnlock} aria-label="Unlock your AI key" data-testid="front-page-unlock">
                <Lock /> Unlock
              </Button>
            ) : keyStep.state === "failed" ? (
              // The signer didn't answer: the key is there, so asking again is the fix, not Connect.
              <Button
                size="sm"
                onClick={onUnlock}
                aria-label="Retry reading your AI key"
                data-testid="front-page-setup-key-retry"
              >
                <RotateCcw /> Retry
              </Button>
            ) : (
              <Button asChild size="sm" data-testid="front-page-connect">
                <Link href={AI_SETTINGS} aria-label="Connect an AI key">
                  Connect <ChevronRight />
                </Link>
              </Button>
            )
          }
        />
        <SetupRow
          testId="front-page-setup-wot"
          label="Web of trust"
          state={wot.state}
          dataState={wot.state}
          reason={wot.state === "pending" ? wot.phase : wot.state === "todo" ? wot.why : undefined}
          note={wotNote(wot)}
          action={<WotAction wot={wot} />}
        />
      </ul>
    </Card>
  );
}

const WOT_PHASE_WORD = { calculating: "Calculating…", publishing: "Publishing…", indexing: "Almost ready" } as const;

/** What the reader waits for, or why there is something to do; nothing while it is done or to set up. */
function wotNote(wot: WotStep): string | undefined {
  if (wot.state === "pending") {
    return wot.phase === "indexing"
      ? "Your rankings are ready. Search picks them up in a few minutes."
      : "Your rankings are being prepared. This takes a few minutes.";
  }
  if (wot.state === "todo" && wot.why === "uncalculated") return "Your rankings haven't been calculated yet.";
  if (wot.state === "todo" && wot.why === "failed") return "The last calculation didn't finish.";
  if (wot.state === "todo" && wot.why === "activate") {
    return "Your rankings are published. Activate Brainstorm so search can rank through them.";
  }
  return undefined;
}

/**
 * The web of trust row's right side. A calculation is started, or retried, on the dashboard,
 * which knows the follows it needs and asks before it publishes anything.
 */
function WotAction({ wot }: { wot: WotStep }) {
  if (wot.state === "done") {
    return (
      <ChangeLink href="/setup" label="Web of trust: ready. Change" testId="front-page-setup-wot-change">
        Ready
      </ChangeLink>
    );
  }
  if (wot.state === "pending") {
    return (
      <span className="text-sm text-muted-foreground" data-testid="front-page-setup-wot-status">
        {WOT_PHASE_WORD[wot.phase]}
      </span>
    );
  }
  const [href, text, label, testId] =
    wot.why === "setup"
      ? ["/setup", "Set up", "Set up your web of trust", "front-page-setup-wot-action"]
      : wot.why === "failed"
        ? ["/dashboard", "Retry", "Retry your web of trust calculation", "front-page-setup-wot-retry"]
        : wot.why === "activate"
          ? [
              "/setup/activate",
              "Activate",
              "Activate Brainstorm for your web of trust",
              "front-page-setup-wot-activate",
            ]
          : ["/dashboard", "Calculate", "Calculate your web of trust", "front-page-setup-wot-calculate"];
  return (
    <Button asChild size="sm" data-testid={testId}>
      <Link href={href} aria-label={label}>
        {text} <ChevronRight />
      </Link>
    </Button>
  );
}

const STEP_STATE_WORD = { done: "Done", todo: "To do", pending: "In progress" } as const;

function SetupRow({
  testId,
  label,
  state,
  dataState,
  reason,
  note,
  action,
}: {
  testId: string;
  label: string;
  state: "done" | "todo" | "pending";
  dataState: string;
  /** Why it is to do or pending, for tests and the curious; not shown. */
  reason?: string;
  note?: string;
  action: React.ReactNode;
}) {
  return (
    <li className="py-2.5 first:pt-0 last:pb-0" data-testid={testId} data-state={dataState} data-reason={reason}>
      <div className="flex min-h-9 items-center gap-3">
        <span
          aria-hidden
          className={cn(
            "grid h-6 w-6 shrink-0 place-items-center rounded-full",
            state === "done" && "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
            state === "pending" && "bg-brand-primary/15 text-brand-primary",
            state === "todo" && "border-2 border-slate-300 dark:border-slate-600",
          )}
        >
          {state === "done" ? (
            <Check className="h-3.5 w-3.5" />
          ) : state === "pending" ? (
            <Hourglass className="h-3.5 w-3.5" />
          ) : null}
        </span>
        <span className="min-w-0 flex-1 text-sm font-medium text-foreground">
          {label}
          <span className="sr-only">: {STEP_STATE_WORD[state]}</span>
        </span>
        <span className="flex min-w-0 shrink-0 justify-end">{action}</span>
      </div>
      {note && (
        <p className="mt-1 pl-9 text-xs text-muted-foreground" role="status">
          {note}
        </p>
      )}
    </li>
  );
}

/** A done row's way back in: its status, quiet, as the link that changes it. */
function ChangeLink({
  href,
  label,
  testId,
  children,
}: {
  href: string;
  label: string;
  testId: string;
  children: React.ReactNode;
}) {
  return (
    <Button
      asChild
      variant="ghost"
      size="sm"
      className="-mr-2 max-w-[11rem] gap-1 px-2 font-normal text-muted-foreground sm:max-w-xs"
    >
      <Link href={href} aria-label={label} data-testid={testId}>
        <span className="truncate">{children}</span>
        <ChevronRight />
      </Link>
    </Button>
  );
}

const STEPS = ["probe", "pull", "plan", "write", "check"] as const;

/** What a print is doing, read out as it changes, whether or not its steps are open. */
function PrintStatus({ progress }: { progress: PrintProgress }) {
  const now = useNow(60_000);
  return (
    <p className="sr-only" role="status" aria-live="polite" data-testid="front-page-progress-status">
      {statusLine(progress, now, false)}
    </p>
  );
}

/** The print, step by step, with what leaving it does and the way to stop it. */
function Progress({ progress, onCancel }: { progress: PrintProgress; onCancel: () => void }) {
  // Each second while the model is quiet, so the wait's clock moves; each minute otherwise.
  const waiting = progress.step === "write" && progress.write?.phase === "waiting";
  const now = useNow(waiting ? 1_000 : 60_000);
  const at = STEPS.indexOf(progress.step);
  // An installed app has no tab, and a phone stops it once it is off the screen (services/printJob).
  const [installed] = useState(isInstalledApp);
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const pull = progress.pull;
  const label: Record<(typeof STEPS)[number], string> = {
    probe: "Checking your ranking",
    pull: pull ? `Reading the desks · ${pull.events.toLocaleString()} posts` : `Reading ${DESKS.length} desks`,
    plan: PLANNING,
    write: progress.step === "write" ? writeLine(progress, now) : progress.round > 1 ? "Fixing the page" : "Writing",
    check: "Checking quotes, pictures and links",
  };
  const secondary = progress.step === "write" ? writeDetail(progress) : null;
  return (
    <div className="space-y-4" data-testid="front-page-progress">
      <div data-testid="front-page-steps">
        <ol className="space-y-3" aria-hidden="true">
          {STEPS.map((s, i) => {
            const state = i < at ? "done" : i === at ? "now" : "todo";
            return (
              <li
                key={s}
                className="flex items-center gap-3 text-sm"
                data-testid={`front-page-step-${s}`}
                data-state={state}
              >
                <span
                  className={cn(
                    "grid h-6 w-6 shrink-0 place-items-center rounded-full",
                    state === "done" && "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
                    state === "now" && "bg-brand-primary/15 text-brand-primary",
                    state === "todo" && "bg-muted text-muted-foreground",
                  )}
                >
                  {state === "done" ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : state === "now" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <span className="h-1.5 w-1.5 rounded-full bg-current" />
                  )}
                </span>
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate",
                    state === "todo" ? "text-muted-foreground" : "text-foreground",
                  )}
                  data-testid={s === "write" ? "front-page-write-line" : undefined}
                >
                  {label[s]}
                </span>
                {s === "pull" && state !== "todo" && pull && (
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {pull.desksDone}/{pull.desksTotal}
                  </span>
                )}
                {s === "write" && state === "now" && secondary && (
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{secondary}</span>
                )}
              </li>
            );
          })}
        </ol>
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2 mt-2 text-muted-foreground"
          aria-expanded={open}
          aria-controls={detailsId}
          onClick={() => setOpen((o) => !o)}
          data-testid="front-page-details-toggle"
        >
          <ChevronRight className={cn("mr-1 h-4 w-4 transition-transform", open && "rotate-90")} aria-hidden="true" />
          {open ? "Hide details" : "Show details"}
        </Button>
        <div id={detailsId} hidden={!open}>
          {open && <PrintLog progress={progress} />}
        </div>
      </div>
      {/* What leaving does is the one thing a reader must know. */}
      <p className="text-sm text-muted-foreground" data-testid="front-page-keep-browsing">
        You can keep browsing Brainstorm.{" "}
        {installed
          ? "Keep the app on screen: if you leave it, the print stops, and picks up when you're back."
          : "Keep this tab open."}
      </p>
      <Button variant="outline" className="w-full" onClick={onCancel} data-testid="front-page-cancel">
        Cancel
      </Button>
    </div>
  );
}

/**
 * The print, line by line, and the model's thinking as it streams: for the curious and for
 * a print that seems stuck. Not a live region: read when the reader goes to it.
 */
function PrintLog({ progress }: { progress: PrintProgress }) {
  const thinkingRef = useRef<HTMLPreElement | null>(null);
  useEffect(() => {
    const el = thinkingRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [progress.thinking]);
  const since = (at: number) => `+${elapsed(at - progress.startedAt)}`;
  return (
    <div className="mt-2 space-y-3 border-t border-border pt-3" aria-live="off" data-testid="front-page-details">
      <ol className="space-y-1 text-xs" aria-label="Print log">
        {progress.log.map((line, i) => (
          <li key={i} className="flex gap-2">
            <span className="w-10 shrink-0 tabular-nums text-muted-foreground">{since(line.at)}</span>
            <span className="min-w-0 break-words text-foreground">{line.text}</span>
          </li>
        ))}
      </ol>
      {progress.thinking && (
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">Thinking</p>
          <pre
            ref={thinkingRef}
            tabIndex={0}
            aria-label="The model's thinking"
            className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-2 font-mono text-[11px] leading-relaxed text-muted-foreground"
            data-testid="front-page-thinking"
          >
            {progress.thinking}
          </pre>
        </div>
      )}
    </div>
  );
}

function Changes({ changes }: { changes: ResolveChange[] }) {
  const worth = noteworthy(changes);
  if (worth.length === 0) return null;
  return (
    <details className="rounded-xl border border-border bg-card px-4 py-3 text-sm" data-testid="front-page-changes">
      <summary className="cursor-pointer select-none text-muted-foreground">
        {worth.length} {worth.length === 1 ? "thing" : "things"} removed from the page
      </summary>
      <ul className="mt-2 space-y-1">
        {worth.map((c, i) => (
          <li key={i} className="break-all text-xs text-muted-foreground">
            <span className="font-medium uppercase text-foreground">{c.kind}</span> · {c.detail}
          </li>
        ))}
      </ul>
    </details>
  );
}

function Refused({ violations, changes }: { violations: Violation[]; changes: ResolveChange[] }) {
  return (
    <div className="space-y-3" data-testid="front-page-refused">
      <Alert variant="destructive">
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle>The page didn't pass the check</AlertTitle>
        <AlertDescription>
          Something it quoted, linked or pictured isn't in the posts it was written from, so the page isn't shown.
        </AlertDescription>
      </Alert>
      <Card className="divide-y divide-border p-0">
        {violations.slice(0, 20).map((v, i) => (
          <div key={i} className="flex flex-col gap-1 px-4 py-3 text-sm sm:flex-row sm:items-start sm:gap-3">
            <Chip tone="danger" size="sm">
              {v.kind}
            </Chip>
            <div className="min-w-0">
              <p className="text-foreground">{v.detail}</p>
              <p className="break-all font-mono text-xs text-muted-foreground">{v.excerpt}</p>
            </div>
          </div>
        ))}
      </Card>
      <Changes changes={changes} />
    </div>
  );
}

function download(page: Printed) {
  const date = new Date(page.printedAt).toISOString().slice(0, 10);
  // Outside the app's sandbox, the CSP is the page's script barrier (idempotent).
  const url = URL.createObjectURL(new Blob([withPaperCsp(page.html)], { type: "text/html" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `front-page-${date}-${page.code}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * What the paper's frame may do. Never `allow-scripts`: whatever a paper holds, nothing in it
 * runs, and its own policy forbids it a second time. `allow-same-origin` is for this page's
 * sake, not the paper's: without it the page can't see where the reader is in the paper
 * (lib/frontPage/reading). The two together would undo the sandbox; alone, this one gives a
 * page with no script nothing.
 */
const SANDBOX = "allow-same-origin allow-popups allow-popups-to-escape-sandbox";
/**
 * The installed app has no tabs: a new one opens outside it, signed out. There a link to one
 * of the app's own pages takes the app's window, which the frame must be allowed to leave: on
 * the reader's own tap only, and the dress gives that to no other link (lib/frontPage/skin/links).
 */
const INSTALLED_SANDBOX = `${SANDBOX} allow-top-navigation-by-user-activation`;

/**
 * The paper's fonts, once they are in: `undefined` until then, so the paper is drawn once
 * and not a second time when they arrive (a new document would lose the reader's place).
 */
function usePaperFonts(): string | undefined {
  const [fonts, setFonts] = useState(paperFontsNow);
  useEffect(() => {
    if (fonts !== undefined) return;
    let live = true;
    void loadPaperFonts().then((loaded) => live && setFonts(loaded));
    return () => {
      live = false;
    };
  }, [fonts]);
  return fonts;
}

/**
 * Who [html] quotes, for the faces set beside its quotations: `undefined` while they are
 * being found. A paper waits a moment for its faces and no longer: it is then shown with
 * the ones found by then, and is not drawn again when the rest arrive (a new document
 * would lose the reader's place). They are kept for the next time this paper is opened.
 */
function usePaperFaces(html: string): PaperFaces | undefined {
  const [settled, setSettled] = useState<{ html: string; faces: PaperFaces }>();
  const known = html ? paperFacesNow(html) : undefined;
  const mine = settled?.html === html ? settled.faces : undefined;
  useEffect(() => {
    if (!html || mine !== undefined) return;
    // The first answer for this paper stands, whichever it is.
    const settle = (faces: PaperFaces) => setSettled((current) => (current?.html === html ? current : { html, faces }));
    if (known) return settle(known);
    const timer = setTimeout(() => settle(paperFacesSoFar(html) ?? { authors: {}, people: {} }), PAPER_FACES_WAIT_MS);
    void loadPaperFaces(html).then(settle);
    return () => clearTimeout(timer);
  }, [html, mine, known]);
  return mine ?? known;
}

/** The stylesheet of a look other than Brainstorm's: `undefined` until it is in, and for Brainstorm's (./skin has it). */
function useLookCss(look: LookId): string | undefined {
  const [loaded, setLoaded] = useState<{ look: LookId; css: string }>();
  useEffect(() => {
    if (look === "brainstorm") return;
    let live = true;
    const settle = (css: string) => live && setLoaded({ look, css });
    // A look that can't be loaded leaves the paper as it was printed.
    void loadLook(look).then(settle, () => settle(""));
    return () => {
      live = false;
    };
  }, [look]);
  return loaded?.look === look ? loaded.css : undefined;
}

/**
 * The paper on show (today's or a past edition), filling the page under its bars: it
 * scrolls inside its own frame, so the page itself never does (one scrollbar, on a phone
 * too). An edition read back from the site shows a spinner while its bytes are on their
 * way, and says so when no server had them.
 */
function PaperFrame({
  page,
  zone,
  look,
  failed = false,
  room,
  onTurn,
  onRead,
}: {
  page: Printed;
  zone: string;
  /** The look the reader's paper wears; null when only the paper itself can say. */
  look: LookId | null;
  failed?: boolean;
  /** What the page's bars take over it. */
  room: PaperRoom;
  onTurn: (down: boolean) => void;
  onRead: (part: number) => void;
}) {
  const [loaded, setLoaded] = useState(false);
  // Where the paper is read: its links to a person or a note lead to this app's own pages.
  const [app] = useState(() => ({ origin: window.location.origin, installed: isInstalledApp() }));
  const theme = useRootDark() ? "dark" : "light";
  const wears = useMemo(() => look ?? wornLook(page.html) ?? STANDING_LOOK, [look, page.html]);
  const css = useLookCss(wears);
  const fonts = usePaperFonts();
  // Only Brainstorm's look has faces: in another, nobody is looked up.
  const faces = usePaperFaces(wears === "brainstorm" ? page.html : "");
  // The reader's copy, in the look they publish in. Brainstorm's follows the app's theme, with the
  // paper's sections listed under the nameplate and a face beside a quotation, which shows what
  // is known of the person (lib/frontPage/skin); the edition itself stays as printed. It leads with the frame's CSP, which an edition
  // printed elsewhere (another app, the runner) and read back from Blossom may lack: without
  // one a remote image or stylesheet would tell a server the reader's IP.
  const html = useMemo(() => {
    if (!page.html) return "";
    if (wears !== "brainstorm") {
      return css === undefined
        ? ""
        : dressPaper(page.html, { theme, fonts: "", app, look: { id: wears, css }, room: true });
    }
    return fonts !== undefined && faces !== undefined
      ? dressPaper(page.html, { theme, fonts, faces, app, room: true })
      : "";
  }, [page.html, wears, css, theme, fonts, faces, app]);
  const ground = wears === "brainstorm" ? PAPER_GROUND[theme] : LOOK_GROUND[wears];
  // A new document is a new load: the spinner covers the turn from one theme to the other.
  useEffect(() => setLoaded(false), [html]);
  const frame = useRef<HTMLIFrameElement>(null);
  const following = useRef<Following | null>(null);
  const roomNow = useRef(room);
  useLayoutEffect(() => {
    roomNow.current = room;
    following.current?.settle();
  }, [room]);
  const shown = !!html;
  useEffect(() => {
    if (!shown || !frame.current) return;
    const follow = followPaper(frame.current, { room: () => roomNow.current, onTurn, onRead });
    following.current = follow;
    return () => {
      following.current = null;
      follow.stop();
    };
  }, [shown, onTurn, onRead]);
  return (
    // The model writes the layout, and some pages run edge to edge: a margin of the paper's
    // own ground (the look's --paper) keeps the window's edge from clipping a folio's first letter.
    <div
      // At the sides alone: at the top and the foot the paper keeps clear of the bars itself (ROOM_CSS).
      className="relative flex min-h-0 min-w-0 flex-1 px-2 sm:px-4"
      style={{ backgroundColor: ground }}
      data-testid="front-page-paper"
    >
      {!html ? (
        <div className="grid flex-1 place-items-center p-3 text-sm text-muted-foreground">
          {failed && !page.html ? (
            <span data-testid="front-page-frame-missing">None of your file servers had this edition.</span>
          ) : (
            <Loader2 className="h-5 w-5 animate-spin text-slate-400" data-testid="front-page-frame-loading" />
          )}
        </div>
      ) : (
        <>
          {!loaded && (
            <div
              className="pointer-events-none absolute inset-0 grid place-items-center"
              data-testid="front-page-frame-loading"
            >
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          )}
          {/* No scripts can run in it (no allow-scripts), and its links open in a new tab,
              outside the sandbox; in the installed app, the app's own pages open in its window. */}
          <iframe
            ref={frame}
            title={`The Observer, ${editionFullDate(page.printedAt, zone)}`}
            srcDoc={html}
            sandbox={app.installed ? INSTALLED_SANDBOX : SANDBOX}
            referrerPolicy="no-referrer"
            onLoad={() => setLoaded(true)}
            className="block h-full w-full flex-1 border-0"
            style={{ backgroundColor: ground }}
            data-testid="front-page-frame"
          />
        </>
      )}
    </div>
  );
}
