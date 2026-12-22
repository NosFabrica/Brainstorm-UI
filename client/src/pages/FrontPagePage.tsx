import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Hourglass,
  Info,
  Link2,
  Loader2,
  Lock,
  RotateCcw,
  Settings2,
  Share2,
  X,
} from "lucide-react";
import { BrainLogo } from "@/components/BrainLogo";
import { AppHeader } from "@/components/AppHeader";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { SectionHeader } from "@/components/ui/section-header";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Switch } from "@/components/ui/switch";
import { copyToClipboard } from "@/lib/clipboard";
import { mergeSiteEditions, observerNaddr, observerUrl, type EditionEntry } from "@/lib/frontPage/observerSite";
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
  editionFullDate,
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
import { pageWidth } from "@/lib/pageWidth";
import { useHasMywot } from "@/hooks/useHasMywot";
import { useAgentKeys } from "@/hooks/useAgentKeys";
import { useHouseModel } from "@/hooks/useHouseModel";
import { HOUSE_MAX_TOKENS, HOUSE_NAME, houseKey, isHouse } from "@/lib/houseModel";
import { useHouseChoice } from "@/hooks/useHouseChoice";
import { FEATURES } from "@/config/featureFlags";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { useIsMobile } from "@/hooks/use-mobile";
import { logout } from "@/accounts/login-flow";
import { apiRoot, presetForUrl, providerName, type AgentKey } from "@/lib/agentKeys";
import { keyName, sameKey } from "@/lib/assistantKeys";
import { rankModels, type ModelLimits } from "@/lib/frontPage/writer";
import { noteworthy, type ResolveChange } from "@/lib/frontPage/resolve";
import type { Violation } from "@/lib/frontPage/validate";
import { DESKS, shortNpub } from "@/lib/frontPage/desks";
import { cn } from "@/lib/utils";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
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
  withObserverEffort,
  withObserverKey,
  withObserverModel,
  withRememberedModel,
  type WritingEffort,
  observerPlace,
  withObserverPlace,
} from "@/lib/frontPage/observerSchedule";
import {
  browserTimeZone,
  formatClock,
  formatNext,
  nextRunAt,
  readTask,
  type ScheduledTask,
  type TaskTags,
} from "@/lib/scheduledTasks";
import { updateObserverSchedule } from "@/services/observerSchedule";
import { useObserverSchedule } from "@/hooks/useObserverSchedule";
import { DayStrip, TODAY, type StripDay } from "@/components/frontPage/DayStrip";
import { Where } from "@/components/frontPage/Where";
import { FirstRun, type FoundOutcome } from "@/components/frontPage/FirstRun";
import { MakeItYours, type PaperExtras } from "@/components/frontPage/MakeItYours";
import { withFirstRunAnswers, type FirstRunAnswers } from "@/lib/frontPage/firstRun";
import { firstRunSeen, markFirstRunSeen } from "@/lib/frontPage/firstRunSeen";
import {
  STANDING_LOOK,
  type LookId,
  TEAMS_TAG,
  TOPICS_TAG,
  observerList,
  observerMasthead,
  observerMotto,
  observerLook,
  observerOutlets,
  privateSections,
  withObserverList,
  withObserverMasthead,
  withObserverMotto,
  withObserverLook,
  withObserverOutlets,
  withPrivateSections,
} from "@/lib/frontPage/readerSettings";
import type { ObserverPlace } from "@/lib/frontPage/place";
import { MorningSchedule, type ScheduleSites } from "@/components/frontPage/MorningSchedule";
import { useNow } from "@/hooks/useNow";
import { fetchModelList } from "@/services/frontPage";
import { markRoutstr } from "@/services/routstr";
import { estimateSats, formatSats, textModels, type RoutstrModel } from "@/lib/routstr";
import { RoutstrPrintNote, editionEstimate } from "@/components/settings/RoutstrPanel";

/**
 * Today's front page: the Nostr Observer's daily paper, written from the reader's own
 * web of trust by the reader's own AI key. One page in every state: the paper fills it
 * (today's when there is one, printed here, in Amethyst, or anywhere else; else the latest,
 * dated), the days run across the top, and everything about the reader's paper (printing,
 * delivery, publishing) is the "Your paper" panel at the side, a sheet on a phone. With "Publish to my Observer"
 * on, each clean paper also goes to the reader's public Observer site (quartz
 * `plans/2026-11-11-observer-site.md`), and the days across the top read the earlier ones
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

const HEX_KEY = /^[0-9a-f]{64}$/;

/** Where Brainstorm keeps the reader's Blossom servers (Settings › Messages › File servers). */
const FILE_SERVERS_SETTINGS = "/settings?tab=messages&focus=file-servers";

// --- the model list -------------------------------------------------------------

type Models =
  | { status: "loading" }
  /**
   * `routstr`: a Routstr node's entries, with their prices in sats; null for any other endpoint.
   * `limits`: each model's output limit and context window, where the endpoint says them.
   */
  | { status: "listed"; ids: string[]; routstr: Map<string, RoutstrModel> | null; limits: Map<string, ModelLimits> }
  | { status: "unlisted" };

/**
 * The models a key can print with. Brainstorm AI's one model is known already, from the check
 * that offered it (hooks/useHouseModel): it isn't asked for again, so a second ask failing can't
 * leave a reader who has no model field with no model.
 */
function useModels(key: AgentKey | null, houseModel: string | null): Models {
  const listed = useListedModels(houseModel ? null : key);
  const house = useMemo<Models | null>(
    () =>
      houseModel
        ? {
            status: "listed",
            ids: [houseModel],
            routstr: null,
            limits: new Map([[houseModel, { maxOutputTokens: HOUSE_MAX_TOKENS }]]),
          }
        : null,
    [houseModel],
  );
  return house ?? listed;
}

function useListedModels(key: AgentKey | null): Models {
  const [models, setModels] = useState<Models>({ status: "loading" });
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    setModels({ status: "loading" });
    fetchModelList(key, controller.signal)
      .then(({ ids, routstr, limits }) => {
        // A key changed mid-flight: this list is the old key's.
        if (controller.signal.aborted) return;
        if (routstr) markRoutstr(key.url);
        // A Routstr node lists embeddings beside writers: only the ones that write text.
        const writes = routstr ? new Set(textModels(routstr).map((m) => m.id)) : null;
        const ranked = rankModels(writes ? ids.filter((id) => writes.has(id)) : ids);
        const prices = routstr ? new Map(routstr.map((m) => [m.id, m])) : null;
        setModels(
          ranked.length
            ? { status: "listed", ids: ranked, routstr: prices, limits: limits ?? new Map() }
            : { status: "unlisted" },
        );
      })
      .catch(() => {
        if (!controller.signal.aborted) setModels({ status: "unlisted" });
      });
    return () => controller.abort();
  }, [key?.url, key?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  return models;
}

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
  const [publish, setPublish] = useState(() => (pubkey ? readPublish(pubkey) : true));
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
  const syncedSchedule = scheduleState.status === "ready" ? scheduleState.schedule : null;
  const todayZone = printedTodayZone(syncedSchedule, browserTimeZone());

  // The runner the reader's own signed schedule names (its one public `p`; NIP-FB, Runner):
  // their Brainstorm Assistant prints their paper as its own Observer site, which is read
  // beside theirs. A site from any other key that tags them is never asked for.
  const named =
    scheduleState.runners.length === 1 && HEX_KEY.test(scheduleState.runners[0]) && scheduleState.runners[0] !== pubkey
      ? scheduleState.runners[0]
      : null;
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
  // one choice for every app), else the first. One picked here shows at once, until the
  // schedule it was written to lands (or another device's edit does).
  const allKeys = useMemo(() => (keys.status === "ready" ? keys.keys : []), [keys]);
  const scheduleEventId = scheduleState.status === "ready" ? scheduleState.eventId : null;
  const [pickedKey, setPickedKey] = useState<{ eventId: string | null; key: AgentKey } | null>(null);
  const picked =
    pickedKey && pickedKey.eventId === scheduleEventId && allKeys.some((k) => sameKey(k, pickedKey.key))
      ? pickedKey.key
      : null;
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
  // The plan's migration: Brainstorm's first edit writes the model this account remembered
  // in this browser, and never one remembered before the key named its account.
  useEffect(dropUnownedModels, []);
  const migrate = useMemo(
    () => (doc: TaskTags) => (pubkey ? withRememberedModel(doc, allKeys, (url) => readModel(pubkey, url)) : doc),
    [allKeys, pubkey],
  );
  // A past edition, read in the paper's place: its day is in the URL, so the browser's
  // Back returns to today and the link can be passed around the app.
  const [, navigate] = useLocation();
  const askedDay = dayParam(useSearch());
  const asked = askedDay && askedDay !== today?.day ? askedDay : null;
  const opened = asked ? (past.find((e) => e.day === asked) ?? null) : null;
  // With no paper today the newest earlier one is the page, said to be that day's: a reader
  // arriving before the morning's print reads a paper, not a form.
  const latest = !asked && !today ? (past[0] ?? null) : null;
  // Whether the strip's way back to today can step back in history (the reader left today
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
      window.history.back();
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
  const panelId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const printRef = useRef<HTMLButtonElement>(null);
  // The strip's "Print today's": the panel, and Print in it, wherever the reader was. Focus
  // goes to Print, or to the panel while Print is off (setup, a list still loading) and
  // can't take it. The sheet isn't in the page until after it opens, and takes its focus
  // then (`onOpenAutoFocus`), so the wish is held until one of the two has served it.
  const printWanted = useRef(false);
  const [printAsked, setPrintAsked] = useState(0);
  const focusPanel = (print: boolean) => {
    const press = printRef.current;
    (print && press && !press.disabled ? press : panelRef.current)?.focus();
  };
  const askPrint = () => {
    printWanted.current = true;
    setPanel(true);
    setPrintAsked((n) => n + 1);
  };
  useEffect(() => {
    if (!printWanted.current || !panelRef.current) return;
    printWanted.current = false;
    focusPanel(true);
  }, [printAsked]);
  // The days across the top: today's place first, then the earlier papers, newest first.
  const tabs = editionTabs(
    past.map((e) => ({ at: editionAt(e), timed: e.printedAt !== undefined })),
    when.now,
    when.zone,
    !!today,
  );
  const stripDays: StripDay[] = past.map((edition, i) => {
    const code = edition.from === "site" ? edition.entry.code : edition.paper.code;
    return {
      day: edition.day,
      ...tabs[i],
      lead: pastHeadline(edition) ?? (code ? `Edition No. ${code}` : null),
    };
  });
  const dayStrip = (
    <DayStrip
      printedToday={!!today}
      todayDate={editionFullDate(when.now, when.zone)}
      current={asked ?? latest?.day ?? TODAY}
      days={stripDays}
      // With no paper today the first place is the way to print it.
      onToday={today ? backToToday : askPrint}
      onDay={(day) => {
        const edition = past.find((e) => e.day === day);
        if (edition) openPast(edition);
      }}
    />
  );

  // Read by the print job when a paper is ready, not when Print was pressed: turning
  // publishing off while the paper is being written keeps that paper private.
  // A choice the schedule didn't take holds here, but the reader's other devices don't know it.
  const [publishSaveError, setPublishSaveError] = useState<string | null>(null);
  const choosePublish = (on: boolean) => {
    setPublish(on);
    setPublishSaveError(null);
    if (!pubkey) return;
    void writePublish(pubkey, on).then((saved) => {
      if (saved && !saved.success) setPublishSaveError(saved.error ?? "Couldn't save it to your schedule.");
    });
    if (!on) declinePublish(pubkey);
  };
  const displayName = user?.displayName ?? "";

  const models = useModels(key, printsWithHouse && house.status === "ready" ? house.model : null);
  // The model is one provider's: when the key changes, the last provider's choice is
  // not sent to the new one while its list loads. The schedule's `model` (one choice for
  // every app) comes first, when it is for this key's endpoint; then what this browser
  // last used there; then the endpoint's first.
  const scheduledModel = keyFits ? observerModel(syncedSchedule) : null;
  const [chosen, setChosen] = useState<{ url: string; id: string } | null>(null);
  const model = key && chosen?.url === key.url ? chosen.id : "";
  useEffect(() => {
    if (!key) return;
    const remembered = scheduledModel ?? (pubkey && !isHouse(key.url) ? readModel(pubkey, key.url) : null);
    if (models.status === "listed") {
      const usable = remembered && (remembered === scheduledModel || models.ids.includes(remembered));
      setChosen({ url: key.url, id: usable ? remembered : models.ids[0] });
    } else if (models.status === "unlisted") {
      setChosen({ url: key.url, id: remembered ?? "" });
    } else {
      setChosen(null);
    }
  }, [key?.url, models, scheduledModel]); // eslint-disable-line react-hooks/exhaustive-deps

  // A choice made here goes to the schedule, so every app prints with it.
  // The pickers hold while one saves (the service runs every edit after the one before).
  const [setting, setSetting] = useState<{ saving: boolean; error: string | null }>({ saving: false, error: null });
  /** One setting's edit of the schedule; a first edit also carries the plan's migration. */
  const writeSetting = (change: (doc: TaskTags) => TaskTags) =>
    updateObserverSchedule((d) => {
      const out = change(d);
      return out === d ? d : migrate(out);
    }).then((outcome) => {
      // Where the last save is, when some write relays never take a schedule: said in the panel.
      if (outcome.success && pubkey) {
        setSavedTo(
          outcome.refusing?.length
            ? { pubkey, held: outcome.accepted ?? 0, total: outcome.total ?? 0, refusing: outcome.refusing }
            : null,
        );
      }
      return outcome;
    });
  const [savedTo, setSavedTo] = useState<{ pubkey: string; held: number; total: number; refusing: string[] } | null>(
    null,
  );
  const saveSetting = async (change: (doc: TaskTags) => TaskTags): Promise<boolean> => {
    setSetting({ saving: true, error: null });
    const outcome = await writeSetting(change);
    setSetting({
      saving: false,
      error: outcome.success || outcome.cancelled ? null : (outcome.error ?? "Couldn't save it to your schedule."),
    });
    return outcome.success;
  };
  // The typed model last sent to the schedule, for this key: Enter and then leaving the
  // field are one commit, not two. Forgotten when the save fails, so it can be sent again.
  const committedModel = useRef<{ url: string; id: string } | null>(null);

  const chooseModel = (id: string) => {
    if (!key) return;
    setChosen({ url: key.url, id });
    if (pubkey && !isHouse(key.url)) writeModel(pubkey, key.url, id);
  };
  /**
   * The model as picked, written to the schedule (a typed id once the field is left). Never
   * Brainstorm AI's: the schedule is for the reader's own key, which a server may print with.
   */
  const commitModel = (typed: string) => {
    const id = typed.trim();
    if (!key || isHouse(key.url) || !id || id === scheduledModel) return;
    const last = committedModel.current;
    if (last && last.url === key.url && last.id === id) return;
    const commit = { url: key.url, id };
    committedModel.current = commit;
    void saveSetting((d) => {
      const out = withObserverModel(d, id);
      // The model is the key's endpoint's: a `key` naming another endpoint goes with it.
      const choice = observerKeyChoice(readTask(out));
      return choice && apiRoot(choice.url) !== apiRoot(key.url) ? withObserverKey(out, key) : out;
    }).then((saved) => {
      if (!saved && committedModel.current === commit) committedModel.current = null;
    });
  };
  const chooseKey = (next: AgentKey) => {
    if (setting.saving || (key && sameKey(next, key))) return;
    nameHouse(false);
    committedModel.current = null;
    setPickedKey({ eventId: scheduleEventId, key: next });
    void saveSetting((d) => {
      const out = withObserverKey(d, next);
      // Another endpoint's model doesn't apply to this one: its default (or what this
      // browser last used there) does.
      const prev = pickObserverKey(readTask(d), allKeys);
      return prev && apiRoot(prev.url) === apiRoot(next.url) ? out : withObserverModel(out, null);
    });
  };

  /**
   * Brainstorm AI, picked here: named for this account, and, where the Observer service can
   * write with it, for the schedule too (its `key` is HOUSE_KEY_URL, its `model` goes), so
   * every app and the Assistant print with it. A schedule not made yet isn't made for it.
   */
  const scheduleHouse = () => {
    if (!FEATURES.observerFallback || !syncedSchedule || namesHouse(syncedSchedule)) return;
    committedModel.current = null;
    void saveSetting((d) => withObserverModel(withHouseKey(d), null));
  };
  const chooseHouse = () => {
    if (setting.saving) return;
    setPickedKey(null);
    nameHouse(true);
    scheduleHouse();
  };
  /** Back to the reader's key: the schedule's, or, where it names Brainstorm AI, their first. */
  const chooseOwnKey = () => {
    if (setting.saving) return;
    nameHouse(false);
    if (namesHouse(syncedSchedule) && allKeys[0]) chooseKey(allKeys[0]);
  };
  // Brainstorm AI prints here while the schedule names one of the reader's keys.
  const scheduleOwnKey =
    FEATURES.observerFallback && !!syncedSchedule && !!observerKeyChoice(syncedSchedule) && !namesHouse(syncedSchedule);

  // The writing effort: the schedule's `effort` (one choice for every app, the Assistant
  // included). One picked here shows at once, until the schedule it was written to lands (or
  // another device's edit does).
  const scheduledEffort = observerEffort(syncedSchedule);
  const [pickedEffort, setPickedEffort] = useState<{ eventId: string | null; effort: WritingEffort } | null>(null);
  const effort = pickedEffort && pickedEffort.eventId === scheduleEventId ? pickedEffort.effort : scheduledEffort;
  const chooseEffort = (next: WritingEffort) => {
    if (setting.saving || next === effort) return;
    setPickedEffort({ eventId: scheduleEventId, effort: next });
    void saveSetting((d) => withObserverEffort(d, next));
  };

  // Where the reader is, for their weather: the schedule's `place`. One picked here shows at
  // once, until the schedule it was written to lands. Nothing here uses it, so a choice the
  // schedule didn't take is not kept: the panel says so and shows what the schedule holds.
  const scheduledPlace = useMemo(() => observerPlace(syncedSchedule), [syncedSchedule]);
  const [pickedPlace, setPickedPlace] = useState<{ eventId: string | null; place: ObserverPlace | null } | null>(null);
  const place = pickedPlace && pickedPlace.eventId === scheduleEventId ? pickedPlace.place : scheduledPlace;
  const [placeSave, setPlaceSave] = useState<{ saving: boolean; error: string | null }>({ saving: false, error: null });
  const choosePlace = (next: ObserverPlace | null) => {
    if (placeSave.saving || extrasSave.saving || setting.saving) return;
    setPickedPlace({ eventId: scheduleEventId, place: next });
    setPlaceSave({ saving: true, error: null });
    void writeSetting((d) => withObserverPlace(d, next)).then((outcome) => {
      if (!outcome.success) setPickedPlace(null);
      setPlaceSave({
        saving: false,
        error: outcome.success || outcome.cancelled ? null : (outcome.error ?? "Couldn't save it to your schedule."),
      });
    });
  };

  // Whether that forecast goes into the paper the reader publishes: the schedule's `private`
  // tag, private until they say otherwise. Saved on its own, like the place it belongs to.
  const [pickedWeather, setPickedWeather] = useState<{ eventId: string | null; shown: boolean } | null>(null);
  const weatherShown =
    pickedWeather && pickedWeather.eventId === scheduleEventId
      ? pickedWeather.shown
      : scheduleState.status === "ready" && !privateSections(scheduleState.doc).includes("weather");
  const showWeather = (shown: boolean) => {
    if (placeSave.saving || extrasSave.saving || setting.saving) return;
    setPickedWeather({ eventId: scheduleEventId, shown });
    setPlaceSave({ saving: true, error: null });
    void writeSetting((d) => {
      const others = privateSections(d).filter((s) => s !== "weather");
      return withPrivateSections(d, shown ? others : ["weather", ...others]);
    }).then((outcome) => {
      if (!outcome.success) setPickedWeather(null);
      setPlaceSave({
        saving: false,
        error: outcome.success || outcome.cancelled ? null : (outcome.error ?? "Couldn't save it to your schedule."),
      });
    });
  };

  // What makes the paper the reader's own: its name, their teams and topics and the outlets they
  // follow, plain tags on the schedule that a print made here reads (lib/frontPage/readerSettings).
  // The panel edits them as one draft; a save that landed shows at once, until its event does.
  const scheduleDoc = scheduleState.status === "ready" ? scheduleState.doc : null;
  const scheduledExtras = useMemo<PaperExtras>(
    () => ({
      name: (scheduleDoc && observerMasthead(scheduleDoc)) ?? "",
      motto: (scheduleDoc && observerMotto(scheduleDoc)) ?? "",
      look: scheduleDoc ? observerLook(scheduleDoc) : STANDING_LOOK,
      teams: scheduleDoc ? observerList(scheduleDoc, TEAMS_TAG) : [],
      topics: scheduleDoc ? observerList(scheduleDoc, TOPICS_TAG) : [],
      outlets: scheduleDoc ? observerOutlets(scheduleDoc) : [],
      keptPrivate: scheduleDoc ? privateSections(scheduleDoc).filter((s) => s !== "weather") : [],
    }),
    [scheduleDoc],
  );
  // What a look is previewed on: the paper on the page, else the newest there is.
  const newestPaper = viewed?.html || (latest ? paperOf(latest).html : "");
  const lookPaper = useMemo(
    () => (newestPaper && scheduleDoc ? { html: newestPaper, keptPrivate: privateSections(scheduleDoc) } : null),
    [newestPaper, scheduleDoc],
  );
  const [savedExtras, setSavedExtras] = useState<{ eventId: string | null; extras: PaperExtras } | null>(null);
  const extras = savedExtras && savedExtras.eventId === scheduleEventId ? savedExtras.extras : scheduledExtras;
  // The paper here wears the look it is published in. A locked schedule can't say which: the last
  // this device knew stands in for it, and failing that the paper's own (PaperFrame).
  const scheduledLook = scheduleDoc ? extras.look : null;
  useEffect(() => {
    if (pubkey && scheduledLook) rememberLook(pubkey, scheduledLook);
  }, [pubkey, scheduledLook]);
  const paperLook = scheduledLook ?? (pubkey ? rememberedLook(pubkey) : null);
  const [extrasSave, setExtrasSave] = useState<{ saving: boolean; error: string | null }>({
    saving: false,
    error: null,
  });
  const saveExtras = (next: PaperExtras) => {
    if (extrasSave.saving || placeSave.saving || setting.saving) return;
    const eventId = scheduleEventId;
    setExtrasSave({ saving: true, error: null });
    void writeSetting((d) =>
      withPrivateSections(
        withObserverLook(
          withObserverMotto(
            withObserverMasthead(
              withObserverOutlets(
                withObserverList(withObserverList(d, TEAMS_TAG, next.teams), TOPICS_TAG, next.topics),
                next.outlets,
              ),
              next.name,
            ),
            next.motto,
          ),
          next.look,
        ),
        // This form decides for teams, topics and outlets; what the schedule says of the weather stays.
        [...privateSections(d).filter((s) => s === "weather"), ...next.keptPrivate],
      ),
    ).then((outcome) => {
      if (outcome.success) setSavedExtras({ eventId, extras: next });
      setExtrasSave({
        saving: false,
        error: outcome.success || outcome.cancelled ? null : (outcome.error ?? "Couldn't save it to your schedule."),
      });
    });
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
    const outcome = await writeSetting((d) => withFirstRunAnswers(d, answers, at));
    if (outcome.success) {
      markFirstRunSeen(pubkey);
      return { ok: true };
    }
    return { ok: false, error: outcome.cancelled ? null : (outcome.error ?? "Couldn't save it to your schedule.") };
  };

  // The picked model's Routstr prices, for the estimate and the balance check.
  const routstrModel = (models.status === "listed" && models.routstr?.get(model)) || null;
  // Held still between renders: the schedule card is memoized against the streamed chunks.
  const scheduleKeyNote = useMemo(
    // Brainstorm AI is no Routstr node: nothing is asked of it as one.
    () => (
      <RoutstrPrintNote entry={printsWithHouse ? null : key} model={routstrModel} variant="schedule" effort={effort} />
    ),
    [key, printsWithHouse, routstrModel, effort],
  );

  const print = () => {
    if (!key || !pubkey || !model) return;
    // The sheet would cover the progress: it steps aside.
    if (narrow) setPanel(false);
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

  // The model list's handlers keep their identity: the memoized picker then sits out every
  // print-job update (ten a second while a paper streams), and its hundreds of items with it.
  const modelHandlers = useRef({ chooseModel, commitModel, listed: false });
  modelHandlers.current = { chooseModel, commitModel, listed: models.status === "listed" };
  const onChooseModel = useCallback((id: string) => {
    const h = modelHandlers.current;
    h.chooseModel(id);
    if (h.listed) h.commitModel(id);
  }, []);
  const onCommitModel = useCallback((id: string) => modelHandlers.current.commitModel(id), []);

  const picker =
    key && blocker === null && printsWithHouse ? (
      <div className="flex flex-col gap-2">
        {allKeys.length > 0 ? (
          <p className="text-xs text-muted-foreground" data-testid="front-page-house">
            Printed by {HOUSE_NAME}, counted against your plan, over your saved key.
            {scheduleOwnKey && " Your scheduled papers still print with the key the schedule names."}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground" data-testid="front-page-house">
            Printed by {HOUSE_NAME}, counted against your plan. To print with a model of your own,{" "}
            <Link href={AI_SETTINGS} className="text-brand-link hover:underline">
              add its key
            </Link>
            .
          </p>
        )}
        {(allKeys.length > 0 || scheduleOwnKey) && (
          <div className="flex flex-wrap gap-2">
            {allKeys.length > 0 && (
              <Button
                size="sm"
                variant="outline"
                disabled={setting.saving}
                onClick={chooseOwnKey}
                data-testid="front-page-own-key"
              >
                Print with your key
              </Button>
            )}
            {scheduleOwnKey && (
              <Button
                size="sm"
                variant="ghost"
                disabled={setting.saving}
                onClick={scheduleHouse}
                data-testid="front-page-schedule-house"
              >
                Schedule {HOUSE_NAME} too
              </Button>
            )}
          </div>
        )}
        <SettingNote saving={setting.saving} error={setting.error} />
      </div>
    ) : (
      key &&
      blocker === null && (
        <div className="flex flex-col gap-2">
          {allKeys.length > 1 && (
            <KeyPicker keys={allKeys} chosen={key} disabled={setting.saving} onChoose={chooseKey} />
          )}
          <ModelPicker
            keyUrl={key.url}
            models={models}
            model={model}
            saving={setting.saving}
            onChoose={onChooseModel}
            onCommit={onCommitModel}
            effort={effort}
          />
          <EffortPicker effort={effort} saving={setting.saving} onChoose={chooseEffort} />
          <RoutstrPrintNote entry={key} model={routstrModel} effort={effort} />
          {house.status === "ready" && (
            <Button
              size="sm"
              variant="ghost"
              className="self-start"
              disabled={setting.saving}
              onClick={chooseHouse}
              data-testid="front-page-use-house"
            >
              Print with {HOUSE_NAME}, on your plan
            </Button>
          )}
          <SettingNote saving={setting.saving} error={setting.error} />
        </div>
      )
    );
  const publishSwitch = <PublishSwitch on={publish} onChange={choosePublish} saveError={publishSaveError} />;
  // Today's paper is the hint, above Print. Open is offered where it does something: from
  // another day it goes to today's, and in the sheet it uncovers the paper.
  const printedHint = today && (
    <PrintedTodayHint
      printedAt={today.printedAt}
      onOpen={asked ? backToToday : narrow ? () => setPanel(false) : undefined}
    />
  );
  // A print reads the paper's name, topics and teams from the schedule this session has
  // open (services/printJob) and prints without them when it isn't, so Print waits for it.
  const settingsAccess: SettingsAccess =
    scheduleState.status === "loading" || scheduleState.status === "locked" || scheduleState.status === "failed"
      ? scheduleState.status
      : "open";
  // The mornings are the Assistant's, and Print still prints here: said at the button, so
  // pressing it is never mistaken for asking the Assistant. Who prints is public in the
  // schedule, so this is known while its time is still locked.
  const assistantPrints = named !== null && named === mywot.taPubkey;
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
  const publishOffer = unpublished && page && (
    <PublishOffer onPublish={() => offerPublish(pubkey, page, displayName)} />
  );
  const notice = publishState.state === "confirm" && pubkey && (
    <ObserverNotice
      pubkey={pubkey}
      onPublish={() => confirmPublish(pubkey, displayName)}
      onNotNow={() => declinePublish(pubkey)}
    />
  );
  const runStatus = (
    <AnimatePresence mode="wait">
      {run.state === "running" && (
        <Fade key="running">
          <Progress progress={job!.progress} onCancel={cancelPrint} />
        </Fade>
      )}
      {run.state === "error" && (
        <Fade key="error">
          <Alert variant="destructive" data-testid="front-page-error">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>No paper today</AlertTitle>
            <AlertDescription>{run.message}</AlertDescription>
          </Alert>
        </Fade>
      )}
      {run.state === "refused" && (
        <Fade key="refused">
          <Refused violations={run.violations} changes={run.changes} />
        </Fade>
      )}
      {run.state === "pending" && pubkey && (
        <Fade key="pending">
          <TurnedAway settled={!!run.settled} onDismiss={() => dismissPending(pubkey)} />
        </Fade>
      )}
    </AnimatePresence>
  );
  const setupCard = setupShown && (
    <SetupChecklist keyStep={keyStep} wot={wotStep} hasEditions={hasEditions} onUnlock={keys.reveal} />
  );
  const checkingLine = blocker === "checking" && (
    <div className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="front-page-checking">
      <Loader2 className="h-4 w-4 animate-spin" /> Checking…
    </div>
  );
  const schedule = pubkey && (
    <MorningSchedule
      schedule={scheduleState}
      reader={pubkey}
      assistant={mywot.taPubkey}
      sites={scheduleSites}
      migrate={migrate}
      keyNote={scheduleKeyNote}
    />
  );
  const statusShown =
    !!notice ||
    !!publishOffer ||
    (publishState.state !== "idle" && publishState.state !== "confirm") ||
    run.state !== "idle";

  // The panel's contents, the same beside the paper and in the sheet.
  // Whether the schedule can be read, and so edited: one that is, or none yet.
  const scheduleReadable =
    scheduleState.status === "ready" || scheduleState.status === "none"
      ? "readable"
      : scheduleState.status === "locked"
        ? "locked"
        : "unknown";
  const panelBody = (
    <div className="space-y-5" onClickCapture={swallowStrayClick}>
      {/* What stands between the reader and a paper leads, while anything does. */}
      {setupCard}
      {checkingLine}
      {blocker === null && (
        <PanelSection label="Print">
          <PrintControls
            picker={picker}
            printedHint={printedHint}
            hint={models.status === "unlisted" && !model && key ? whatToName(key.url) : null}
            busy={busy}
            canPrint={!!model}
            settings={settingsAccess}
            onOpenSettings={scheduleState.reveal}
            again={!!shown}
            assistant={assistantPrints ? assistantPrintsNext(syncedSchedule, now) : null}
            printRef={printRef}
            onPrint={print}
          />
        </PanelSection>
      )}
      {schedule && <PanelSection label="Delivery">{schedule}</PanelSection>}
      <PanelSection label="Publishing">
        {publishSwitch}
        {observerLinks && <ObserverLinks pubkey={observerLinks} />}
      </PanelSection>
      <PanelSection label="Where">
        <Where
          place={place}
          schedule={scheduleReadable}
          saving={placeSave.saving || extrasSave.saving || setting.saving}
          error={placeSave.error}
          onChoose={choosePlace}
          weatherShown={weatherShown}
          onShowWeather={showWeather}
          onUnlock={scheduleState.reveal}
        />
      </PanelSection>
      <PanelSection label="Make it yours">
        <MakeItYours
          name={extras.name}
          motto={extras.motto}
          look={extras.look}
          teams={extras.teams}
          topics={extras.topics}
          outlets={extras.outlets}
          keptPrivate={extras.keptPrivate}
          paper={lookPaper}
          schedule={scheduleReadable}
          saving={extrasSave.saving || placeSave.saving || setting.saving}
          error={extrasSave.error}
          onSave={saveExtras}
          onUnlock={scheduleState.reveal}
          reader={pubkey}
        />
      </PanelSection>
      {/* Who can read all of the above: the private tags are written to the printer the
          schedule names, else to the reader alone (lib/scheduledTasks `privateTagsPeer`). */}
      <p className="flex items-start gap-1.5 text-xs text-muted-foreground" data-testid="front-page-privacy">
        <Lock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
        <span>
          Your paper's settings (when it prints, the model, where you are, what you follow) are encrypted in your
          schedule.{" "}
          {!named
            ? "Only you can read them."
            : named === mywot.taPubkey
              ? "Only you and your Assistant, which prints it, can read them."
              : "Only you and the key it names to print it can read them."}
        </span>
      </p>
      {savedTo && savedTo.pubkey === pubkey && (
        <p className="text-xs text-muted-foreground" data-testid="front-page-relays-note">
          Saved to {savedTo.held} of your {savedTo.total} write relays. {savedTo.refusing.length} of them{" "}
          {savedTo.refusing.length === 1 ? "doesn't" : "don't"} take this kind of event:{" "}
          {savedTo.refusing.map(relayHost).join(", ")}.
        </p>
      )}
    </div>
  );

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
      {/* One page in every state, and it reads like a reader: the whole space under the app
          header, one slim toolbar, the paper scrolling inside its own frame, and the panel
          beside it. What changes is which edition is in the frame. */}
      <div className="flex h-[calc(100dvh-var(--bs-bottom-chrome,0px))] flex-col bg-background">
        {/* The page is all paper and panel, with no corner to spare for a floating button: it
            stood over the text wherever the reader scrolled. It is given a place in the header. */}
        {user && <AppHeader user={user} onLogout={() => logout()} cornerDock />}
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
          {/* `short:` is a phone on its side (tailwind.config): every line of height not
              spent here is the paper's. */}
          <div className="shrink-0 border-b border-border px-3 py-1.5 sm:px-4 short:py-0.5">
            <PaperHeader
              when={when}
              page={viewed}
              strip={dayStrip}
              missingDay={askedMissing ? asked : null}
              panelOpen={panelOpen}
              panelId={panelId}
              onTogglePanel={() => setPanel(!panelOpen)}
            />
          </div>
          <div className="relative flex min-h-0 flex-1">
            <div className="flex min-w-0 flex-1 flex-col">
              {latest && (
                <p
                  // On a short screen the day strip's pressed day says it alone.
                  className="shrink-0 border-b border-border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground sm:px-4 short:hidden"
                  data-testid="front-page-latest"
                >
                  Your latest paper, from{" "}
                  <span className="font-medium text-foreground">{editionFullDate(editionAt(latest), when.zone)}</span>.{" "}
                  {busy ? "Today's is being printed." : "Today's hasn't been printed yet."}
                </p>
              )}
              {statusShown && (
                <div
                  className={cn(pageWidth("standard"), "relative max-h-[45%] shrink-0 space-y-3 overflow-y-auto py-3")}
                >
                  {notice}
                  {publishOffer}
                  <PublishStatus
                    state={publishState}
                    onRetry={() => page && pubkey && offerPublish(pubkey, page, displayName)}
                  />
                  {runStatus}
                </div>
              )}
              {viewed && viewing ? (
                <PaperFrame
                  key={`${viewing.day}-${viewed.code}-${viewed.printedAt}`}
                  page={viewed}
                  zone={when.zone}
                  look={paperLook}
                  failed={failedOf(viewing)}
                />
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
            {panelOpen && !narrow && (
              <aside
                ref={panelRef}
                id={panelId}
                tabIndex={-1}
                aria-label="Your paper"
                // A part that scrolls is positioned (`relative`), here and below: text for a screen
                // reader alone would be laid out against the page, and the page scroll on past it.
                className="relative w-[340px] shrink-0 overflow-y-auto border-l border-border bg-card outline-none"
                data-testid="front-page-panel"
              >
                <div className="p-4">{panelBody}</div>
              </aside>
            )}
          </div>
        </main>
      </div>
      {/* With no room beside the paper, the same panel is a sheet from the bottom: pulled
          down, pressed away or shut with Escape, and the paper keeps the screen behind it. */}
      {narrow && (
        <Drawer open={panelOpen} onOpenChange={setPanel} shouldScaleBackground={false}>
          <DrawerContent
            ref={panelRef}
            id={panelId}
            aria-describedby={undefined}
            className="pb-[env(safe-area-inset-bottom)] outline-none"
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
            <div className="relative max-h-[80dvh] overflow-y-auto p-4">
              <div className="mx-auto w-full max-w-lg">{panelBody}</div>
            </div>
          </DrawerContent>
        </Drawer>
      )}
    </TooltipProvider>
  );
}

/** Below this the panel has no room beside the paper (Tailwind's lg). */
const PANEL_BESIDE = 1024;

/** As long as a double-click takes, and shorter than reading what just appeared. */
const UNLOCK_GUARD_MS = 600;

/**
 * Unlocking puts other controls where Unlock was: Print, and the switch that turns the mornings
 * off. The second click of a double-click would land on them, so for a moment after the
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

/** One part of the "Your paper" panel, named for a screen reader as it is for the eye. */
/** A relay as a reader names it: its host, without the scheme or a trailing slash. */
const relayHost = (url: string) => url.replace(/^wss?:\/\//i, "").replace(/\/+$/, "");

function PanelSection({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section aria-label={label} className="space-y-3">
      <SectionHeader kicker={label} />
      {children}
    </section>
  );
}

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

function Fade({ children }: { children: React.ReactNode }) {
  const reduced = usePrefersReducedMotion();
  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduced ? undefined : { opacity: 0 }}
      transition={{ duration: 0.2 }}
    >
      {children}
    </motion.div>
  );
}

/**
 * What to name in an empty model box: a model the reader's provider is known to have, else whose
 * names to use. A model that runs on the reader's own computer is the example only where the
 * provider is one of those, or an address of the reader's own.
 */
function whatToName(keyUrl: string): string {
  const preset = presetForUrl(keyUrl);
  if (preset?.model) return `e.g. ${preset.model}`;
  return !preset || preset.keyless ? "e.g. llama3.3" : `as ${preset.name} names it`;
}

/** When the reader's Assistant prints next, or why it doesn't; no time while their schedule is locked. */
function assistantPrintsNext(schedule: ScheduledTask | null, now: number): string {
  if (!schedule) return "Your Assistant prints on your schedule.";
  if (!schedule.enabled) return "Your schedule is off, so your Assistant isn't printing.";
  if (schedule.cron === null) return "Your schedule has no time yet, so your Assistant isn't printing.";
  const next = nextRunAt(schedule, now);
  if (next === null) return "This app can't tell from your schedule when your Assistant prints next.";
  return `Your Assistant prints your next paper ${formatNext(next, now)}.`;
}

/** The paper's settings as Print finds them: `open` too when there are none, or none this account can ever read. */
type SettingsAccess = "open" | "loading" | "locked" | "failed";

/** The panel's Print: the model, the reason Print is off when it is, and Print. */
function PrintControls({
  picker,
  printedHint,
  hint,
  busy,
  canPrint,
  settings,
  onOpenSettings,
  again,
  assistant,
  printRef,
  onPrint,
}: {
  picker: React.ReactNode;
  printedHint: React.ReactNode;
  /** What to name, while the reader has yet to type a model (`whatToName`); null when there is nothing to say. */
  hint: string | null;
  busy: boolean;
  canPrint: boolean;
  /** Whether the paper's settings can be read: Print waits while they load, and asks for them when closed. */
  settings: SettingsAccess;
  /** Unlock the settings, or ask the signer again. */
  onOpenSettings: () => void;
  /** Today's paper exists: this prints it again. */
  again: boolean;
  /** When the Assistant prints next (`assistantPrintsNext`), while it prints the mornings; null when it doesn't. */
  assistant: string | null;
  printRef: React.Ref<HTMLButtonElement>;
  onPrint: () => void;
}) {
  const closedId = useId();
  // A print already running shows itself: nothing is asked until the next.
  const opening = !busy && settings === "loading";
  const closed = !busy && (settings === "locked" || settings === "failed") ? settings : null;
  const printLabel = assistant
    ? again
      ? "Print again on this device"
      : "Print on this device"
    : again
      ? "Print again"
      : "Print today's paper";
  return (
    <div className="flex flex-col gap-2">
      {picker}
      {hint && (
        <p className="text-xs text-muted-foreground" data-testid="front-page-model-hint">
          Name a model to print, {hint}
        </p>
      )}
      {printedHint}
      {assistant && (
        <p className="text-xs text-muted-foreground" data-testid="front-page-print-assistant">
          {assistant} {closed ? "You can also print one now" : "This button prints one now"}, while Brainstorm is open.
        </p>
      )}
      {closed ? (
        <>
          <p
            className="flex items-start gap-1.5 text-xs text-muted-foreground"
            id={closedId}
            data-testid="front-page-print-closed"
          >
            <Lock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
            <span>
              {closed === "locked"
                ? "Your paper's settings are locked. Unlock them first,"
                : "Your paper's settings didn't open. Try again first,"}{" "}
              or this paper won't have the name, look, topics or teams you chose.
            </span>
          </p>
          <Button ref={printRef} size="lg" className="w-full" onClick={onOpenSettings} aria-describedby={closedId}>
            {closed === "locked" ? "Unlock your paper's settings" : "Open your paper's settings again"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="w-full"
            onClick={onPrint}
            disabled={!canPrint}
            aria-describedby={closedId}
            data-testid="front-page-print-without"
          >
            Print without them
          </Button>
        </>
      ) : (
        <Button
          ref={printRef}
          size="lg"
          className="w-full"
          onClick={onPrint}
          disabled={busy || opening || !canPrint}
          data-testid="front-page-print"
        >
          {busy || opening ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            // Brainstorm's own mark, not a generic "AI" sparkle.
            <span aria-hidden className="mr-2 flex">
              <BrainLogo size={16} mono />
            </span>
          )}
          {opening ? "Opening your paper's settings" : printLabel}
        </Button>
      )}
    </div>
  );
}

/** Today's paper exists already: say so above Print, with the way to read it. Print stays on. */
function PrintedTodayHint({ printedAt, onOpen }: { printedAt?: number; onOpen?: () => void }) {
  return (
    <div className="flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="front-page-printed-today">
      <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        Already printed today{printedAt !== undefined ? `, ${formatClock(printedAt * 1000)}` : ""}
      </span>
      {onOpen && (
        <Button
          variant="ghost"
          size="sm"
          className="h-7 shrink-0 px-2"
          onClick={onOpen}
          aria-label="Open today's paper"
          data-testid="front-page-printed-today-open"
        >
          Open
        </Button>
      )}
    </div>
  );
}

/**
 * The search relay turned the print away: it doesn't rank through the reader yet. Said until
 * the reader prints again or dismisses it, including once a later check says it ranks now.
 */
function TurnedAway({ settled, onDismiss }: { settled: boolean; onDismiss: () => void }) {
  return (
    <Alert data-testid="front-page-turned-away" data-settled={settled}>
      <AlertTriangle className="h-4 w-4" />
      <AlertTitle>{settled ? "Your ranking is ready now" : "Not printed yet"}</AlertTitle>
      <AlertDescription className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="min-w-0 flex-1">
          {settled
            ? "Search ranks through you now. Print again for today's paper."
            : "Search isn't ranking through you yet, so the print was turned away. It's checked again; print once it's ready."}
        </span>
        <Button variant="ghost" size="sm" onClick={onDismiss} data-testid="front-page-turned-away-dismiss">
          Dismiss
        </Button>
      </AlertDescription>
    </Alert>
  );
}

/** Publish each clean paper to the reader's public Observer site; on unless turned off. */
function PublishSwitch({
  on,
  onChange,
  saveError,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  /** The schedule didn't take the choice: it holds on this device only. */
  saveError: string | null;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label className="flex cursor-pointer items-center justify-between gap-3 text-sm text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <Globe className="h-3.5 w-3.5" /> Publish to my Observer
        </span>
        <Switch checked={on} onCheckedChange={onChange} data-testid="front-page-publish-switch" />
      </label>
      {saveError && (
        <p
          className="text-xs text-amber-700 dark:text-amber-400"
          role="status"
          data-testid="front-page-publish-unsaved"
        >
          Saved on this device only, not for your other devices: {saveError}
        </p>
      )}
    </div>
  );
}

function PublishStatus({ state, onRetry }: { state: PublishState; onRetry: () => void }) {
  if (state.state === "idle" || state.state === "confirm") return null;
  return (
    // Wraps on a phone: the message takes the rest of the line and the action drops below it,
    // rather than cutting the message off.
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm" data-testid="front-page-publish-status">
      {state.state === "publishing" && (
        <>
          <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
          <span className="text-muted-foreground">Publishing to your Observer…</span>
        </>
      )}
      {state.state === "published" && (
        <>
          <Globe className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          <span className="text-muted-foreground">On your Observer</span>
        </>
      )}
      {state.state === "failed" && state.reason === "no-servers" && (
        <>
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
          <span className="min-w-0 flex-1 text-muted-foreground">Your Observer needs a file server</span>
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="h-7 shrink-0 px-2"
            data-testid="front-page-publish-add-server"
          >
            <Link href={FILE_SERVERS_SETTINGS}>Add a Blossom server</Link>
          </Button>
        </>
      )}
      {state.state === "failed" && state.reason !== "no-servers" && (
        <>
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
          <span className="min-w-0 flex-1 text-muted-foreground">{state.message}</span>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 shrink-0 px-2"
            onClick={onRetry}
            data-testid="front-page-publish-retry"
          >
            <RotateCcw className="mr-1 h-3.5 w-3.5" /> Retry
          </Button>
        </>
      )}
    </div>
  );
}

/** Today's paper, printed in this tab, isn't on the reader's Observer: the way to put it there. */
function PublishOffer({ onPublish }: { onPublish: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm" data-testid="front-page-publish-offer">
      <Globe className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 text-muted-foreground">Not on your Observer yet</span>
      <Button
        variant="ghost"
        size="sm"
        className="h-7 shrink-0 px-2"
        onClick={onPublish}
        data-testid="front-page-publish-offer-ok"
      >
        Publish
      </Button>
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
    <Card
      className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:p-5"
      data-testid="front-page-observer-notice"
    >
      <div className="flex min-w-0 flex-1 items-start gap-4">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
          <Globe className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-medium text-foreground">Publish to your public Observer?</p>
          <p className="text-sm text-muted-foreground">
            Anyone can read{" "}
            <a
              href={observerUrl(pubkey)}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-foreground underline underline-offset-2"
            >
              your Observer
            </a>
            . Turn off “Publish to my Observer” in Print to keep papers to yourself.
          </p>
        </div>
      </div>
      <div className="flex shrink-0 gap-2 sm:self-center">
        <Button size="sm" variant="ghost" onClick={onNotNow} data-testid="front-page-observer-notice-later">
          Not now
        </Button>
        <Button size="sm" onClick={onPublish} data-testid="front-page-observer-notice-ok">
          Publish
        </Button>
      </div>
    </Card>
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

function pastHeadline(edition: Edition<Printed>): string | null {
  if (edition.from === "site") return edition.entry.headline?.trim() || null;
  return leadHeadline(edition.paper.html) || null;
}

function IconAction({
  label,
  onClick,
  disabled,
  testId,
  children,
}: {
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  testId: string;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9 text-muted-foreground hover:text-foreground"
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          data-testid={testId}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The page's toolbar: the days across the top, with the one on the page marked, the paper's
 * actions as icons, and the button for the "Your paper" panel. The rest (edition number,
 * model, tokens, what the check removed) is one tap away in the info popover, not chips in
 * the reader's way.
 */
function PaperHeader({
  when,
  page,
  strip,
  missingDay,
  panelOpen,
  panelId,
  onTogglePanel,
}: {
  when: When;
  /** Null with no paper on the page: one loading, none for the asked day, or none at all. */
  page: Printed | null;
  /** The days across the top: it marks the day on the page, so the title is for screen readers. */
  strip: React.ReactNode;
  /** An asked day with no edition: named in the title all the same. */
  missingDay: string | null;
  panelOpen: boolean;
  panelId: string;
  onTogglePanel: () => void;
}) {
  const at = page ? page.printedAt : missingDay ? Date.parse(`${missingDay}T12:00:00Z`) : null;
  return (
    <div className="flex items-center gap-2" data-testid="front-page-header">
      <h1 className="sr-only" data-testid="front-page-day">
        {at !== null ? editionFullDate(at, when.zone) : "The Observer"}
      </h1>
      {strip}
      <div className="flex shrink-0 items-center">
        {page && (
          <IconAction
            label="Download"
            onClick={() => download(page)}
            disabled={!page.html}
            testId="front-page-download"
          >
            <Download className="h-4 w-4" />
          </IconAction>
        )}
        {page && <EditionInfo page={page} zone={when.zone} />}
        <Button
          variant={panelOpen ? "secondary" : "ghost"}
          size="sm"
          // Named in words at every width: a phone's row keeps the room for it (DayStrip's "Print").
          className="ml-1 h-9 gap-1 px-2 text-xs sm:gap-1.5 sm:px-2.5 sm:text-sm"
          onClick={onTogglePanel}
          aria-label="Your paper"
          aria-expanded={panelOpen}
          aria-controls={panelOpen ? panelId : undefined}
          data-testid="front-page-panel-toggle"
        >
          <Settings2 className="h-4 w-4" />
          <span>Your paper</span>
        </Button>
      </div>
    </div>
  );
}

function EditionInfo({ page, zone }: { page: Printed; zone: string }) {
  const tokens = page.usage ? (page.usage.promptTokens ?? 0) + (page.usage.completionTokens ?? 0) : null;
  const rows: [string, string][] = [["Date", editionFullDate(page.printedAt, zone)]];
  if (page.code) rows.push(["Edition", `No. ${page.code}`]);
  // The counts live here, not over the paper: they aren't what the reader came for.
  if (page.events !== undefined) rows.push(["Posts", page.events.toLocaleString()]);
  if (page.quotes !== undefined) rows.push(["Quotes verified", String(page.quotes)]);
  if (page.unanswered) rows.push(["Searches that didn't answer", String(page.unanswered)]);
  if (page.model) rows.push(["Model", page.model]);
  if (tokens) rows.push(["Tokens", tokens.toLocaleString()]);
  if (page.rounds === 2) rows.push(["Check", "Fixed once"]);
  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 text-muted-foreground hover:text-foreground"
              aria-label="About this edition"
              data-testid="front-page-info"
            >
              <Info className="h-4 w-4" />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>About this edition</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="w-72 space-y-3" data-testid="front-page-info-panel">
        <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="truncate text-right font-medium text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
        <Changes changes={page.changes} />
      </PopoverContent>
    </Popover>
  );
}

/** Open, copy or share the reader's Observer site: its web address for people, its naddr for Nostr apps. */
function ObserverLinks({ pubkey }: { pubkey: string }) {
  const [copied, setCopied] = useState<"link" | "naddr" | null>(null);
  const url = observerUrl(pubkey);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const copy = (what: "link" | "naddr", text: string) => {
    void copyToClipboard(text).then((copiedNow) => {
      if (!copiedNow) return;
      setCopied(what);
      setTimeout(() => setCopied((held) => (held === what ? null : held)), 1500);
    });
  };
  return (
    <div className="space-y-2" data-testid="front-page-observer-links">
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="secondary"
          className="flex-1 justify-start"
          onClick={() => copy("link", url)}
          data-testid="front-page-observer-copy-link"
        >
          {copied === "link" ? <Check className="mr-2 h-4 w-4" /> : <Link2 className="mr-2 h-4 w-4" />}
          {copied === "link" ? "Link copied" : "Copy link"}
        </Button>
        {canShare && (
          <Button
            size="sm"
            variant="secondary"
            className="flex-1 justify-start"
            onClick={() => void navigator.share({ title: "My Observer", url }).catch(() => undefined)}
            data-testid="front-page-observer-share"
          >
            <Share2 className="mr-2 h-4 w-4" /> Share
          </Button>
        )}
      </div>
      {/* Wraps: the two names don't fit side by side in the panel beside the paper. */}
      <div className="flex flex-wrap gap-x-2 gap-y-1">
        <Button asChild size="sm" variant="ghost" className="flex-1 justify-start">
          <a href={url} target="_blank" rel="noopener noreferrer" data-testid="front-page-observer-open">
            <ExternalLink className="mr-2 h-4 w-4" /> Open my Observer
          </a>
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="flex-1 justify-start"
          onClick={() => copy("naddr", observerNaddr(pubkey))}
          data-testid="front-page-observer-copy"
        >
          {copied === "naddr" ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
          {copied === "naddr" ? "Copied" : "Copy naddr"}
        </Button>
      </div>
    </div>
  );
}

/** Which of the reader's keys prints, when they have more than one: provider and last four characters only. */
function KeyPicker({
  keys,
  chosen,
  disabled = false,
  onChoose,
}: {
  keys: AgentKey[];
  chosen: AgentKey;
  /** A choice is being saved: the next waits for it. */
  disabled?: boolean;
  onChoose: (key: AgentKey) => void;
}) {
  const index = keys.findIndex((k) => sameKey(k, chosen));
  return (
    <Select
      value={String(index)}
      disabled={disabled}
      onValueChange={(v) => keys[Number(v)] && onChoose(keys[Number(v)])}
    >
      <SelectTrigger aria-label="AI key" data-testid="front-page-key">
        <SelectValue placeholder="AI key" />
      </SelectTrigger>
      <SelectContent>
        {keys.map((k, i) => (
          // The index, never the key, names the option.
          <SelectItem key={i} value={String(i)}>
            {keyName(k)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Saving a choice to the schedule, or why it stayed in this browser. */
function SettingNote({ saving, error }: { saving: boolean; error: string | null }) {
  if (saving) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="front-page-setting-saving">
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> Saving for your other apps…
      </p>
    );
  }
  if (!error) return null;
  return (
    <p className="text-xs text-muted-foreground" data-testid="front-page-setting-error">
      Used here only: {error}
    </p>
  );
}

/**
 * The model list. Memoized, with its items worked out once per list, model and effort: a
 * Routstr node lists hundreds, each priced, and the page re-renders on every streamed chunk.
 */
const ModelPicker = memo(function ModelPicker({
  keyUrl,
  models,
  model,
  saving = false,
  onChoose,
  onCommit,
  effort = "standard",
}: {
  keyUrl: string;
  models: Models;
  model: string;
  /** The writing effort the sats estimate is for. */
  effort?: WritingEffort;
  /** A choice is being saved: the field holds still (and keeps focus) until it is. */
  saving?: boolean;
  onChoose: (id: string) => void;
  /** A typed model id, once the field is left or Enter pressed. */
  onCommit?: (id: string) => void;
}) {
  const items = useMemo(() => {
    if (models.status !== "listed") return null;
    // One estimate for the effort, then each model's price over it.
    const tokens = editionEstimate(effort);
    // The schedule's model, when the endpoint's list doesn't name it: still the reader's choice.
    return (model && !models.ids.includes(model) ? [model, ...models.ids] : models.ids).map((id) => {
      const sats = models.routstr ? estimateSats(models.routstr.get(id), tokens) : null;
      return (
        <SelectItem key={id} value={id}>
          {id}
          {sats !== null && (
            <span className="ml-2 text-xs text-muted-foreground" data-testid="front-page-model-sats">
              ≈ {formatSats(sats)}
            </span>
          )}
        </SelectItem>
      );
    });
  }, [models, model, effort]);
  if (models.status === "loading") {
    return (
      <div className="flex h-10 items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> {providerName(keyUrl)}
      </div>
    );
  }
  if (models.status === "unlisted") {
    return (
      <Input
        value={model}
        readOnly={saving}
        aria-busy={saving || undefined}
        onChange={(e) => onChoose(e.target.value.trim())}
        onBlur={(e) => onCommit?.(e.target.value.trim())}
        onKeyDown={(e) => {
          if (e.key === "Enter") onCommit?.(e.currentTarget.value.trim());
        }}
        placeholder={`Model id on ${providerName(keyUrl)}`}
        aria-label="Model"
        data-testid="front-page-model-input"
      />
    );
  }
  return (
    <Select value={model} onValueChange={onChoose} disabled={saving}>
      <SelectTrigger aria-label="Model" data-testid="front-page-model">
        <SelectValue placeholder="Model" />
      </SelectTrigger>
      <SelectContent className="max-h-72">{items}</SelectContent>
    </Select>
  );
});

const EFFORTS: { value: WritingEffort; label: string }[] = [
  { value: "standard", label: "Standard" },
  { value: "deep", label: "Deep" },
];

/**
 * "Writing effort": Standard or Deep, kept in the schedule (its `effort` param) so every app
 * and the Assistant print with it. Deep says it costs more; a Routstr key's estimate shows how much.
 */
function EffortPicker({
  effort,
  saving,
  onChoose,
}: {
  effort: WritingEffort;
  saving: boolean;
  onChoose: (effort: WritingEffort) => void;
}) {
  const labelId = useId();
  return (
    <div className="flex flex-col gap-1.5" data-testid="front-page-effort">
      <span id={labelId} className="text-xs font-medium text-muted-foreground">
        Writing effort
      </span>
      {/* One radio group: Tab reaches the chosen effort, the arrow keys move between them. */}
      <ToggleGroup
        type="single"
        value={effort}
        onValueChange={(v) => {
          const picked = EFFORTS.find((e) => e.value === v);
          if (picked) onChoose(picked.value);
        }}
        disabled={saving}
        aria-labelledby={labelId}
        className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
      >
        {EFFORTS.map(({ value, label }) => (
          <ToggleGroupItem
            key={value}
            value={value}
            className={cn(
              "h-auto rounded-md px-3 py-1.5 text-sm font-normal transition-colors disabled:opacity-60",
              "text-muted-foreground hover:bg-transparent hover:text-foreground",
              "data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-sm",
            )}
            data-testid={`front-page-effort-${value}`}
          >
            {label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {effort === "deep" && (
        <p className="text-xs text-muted-foreground" data-testid="front-page-effort-note">
          Deep lets the model think longer before it plans and writes. It costs more.
        </p>
      )}
    </div>
  );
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
      : "Your rankings are on their way. This takes a few minutes.";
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

function Progress({ progress, onCancel }: { progress: PrintProgress; onCancel: () => void }) {
  // Each second while the model is quiet, so the wait's clock moves; each minute otherwise.
  const waiting = progress.step === "write" && progress.write?.phase === "waiting";
  const now = useNow(waiting ? 1_000 : 60_000);
  const at = STEPS.indexOf(progress.step);
  // A line and a note while it prints, so the paper beneath keeps the screen; the steps are a tap away.
  const [unfolded, setUnfolded] = useState(false);
  // An installed app has no tab, and a phone stops it once it is off the screen (services/printJob).
  const [installed] = useState(isInstalledApp);
  const [open, setOpen] = useState(false);
  const stepsId = useId();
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
    <Card className="p-2 sm:p-3" data-testid="front-page-progress">
      {/* The one line read out as it changes: the step, never the clock or the log. */}
      <p className="sr-only" role="status" aria-live="polite" data-testid="front-page-progress-status">
        {statusLine(progress, now, false)}
      </p>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className="flex min-h-9 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-1 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-expanded={unfolded}
          aria-controls={stepsId}
          aria-label={unfolded ? "Hide the steps" : "Show the steps"}
          onClick={() => setUnfolded((u) => !u)}
          data-testid="front-page-progress-toggle"
        >
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand-primary/15 text-brand-primary">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          </span>
          <span className="min-w-0 flex-1 truncate text-foreground">{statusLine(progress, now)}</span>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {at + 1} of {STEPS.length}
          </span>
          <ChevronRight
            className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", unfolded && "rotate-90")}
            aria-hidden="true"
          />
        </button>
        <Button variant="ghost" size="sm" className="shrink-0 px-2" onClick={onCancel} data-testid="front-page-cancel">
          <X className="hidden h-4 w-4 sm:mr-1.5 sm:block" aria-hidden="true" />
          Cancel
        </Button>
      </div>
      {/* Always in view, folded or not: what leaving does is the one thing a reader must know. */}
      <p className="px-2 pb-1 pt-1.5 text-xs text-muted-foreground" data-testid="front-page-keep-browsing">
        You can keep browsing Brainstorm.{" "}
        {installed
          ? "Keep the app on screen: if you leave it, the print stops, and picks up when you're back."
          : "Keep this tab open."}
      </p>
      <div id={stepsId} hidden={!unfolded} className="px-2 pb-2 pt-3" data-testid="front-page-steps">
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
        <div className="mt-2 flex items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2 text-muted-foreground"
            aria-expanded={open}
            aria-controls={detailsId}
            onClick={() => setOpen((o) => !o)}
            data-testid="front-page-details-toggle"
          >
            <ChevronRight className={cn("mr-1 h-4 w-4 transition-transform", open && "rotate-90")} aria-hidden="true" />
            {open ? "Hide details" : "Show details"}
          </Button>
        </div>
        <div id={detailsId} hidden={!open}>
          {open && <PrintLog progress={progress} />}
        </div>
      </div>
    </Card>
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
          It quoted, linked or showed something the corpus doesn't back, so it isn't shown.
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

const SANDBOX = "allow-popups allow-popups-to-escape-sandbox";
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
 * The paper on show (today's or a past edition), filling the space under the toolbar: it
 * scrolls inside its own frame, so the page itself never does (one scrollbar, on a phone
 * too). An edition read back from the site shows a spinner while its bytes are on their
 * way, and says so when no server had them.
 */
function PaperFrame({
  page,
  zone,
  look,
  failed = false,
}: {
  page: Printed;
  zone: string;
  /** The look the reader's paper wears; null when only the paper itself can say. */
  look: LookId | null;
  failed?: boolean;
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
      return css === undefined ? "" : dressPaper(page.html, { theme, fonts: "", app, look: { id: wears, css } });
    }
    return fonts !== undefined && faces !== undefined ? dressPaper(page.html, { theme, fonts, faces, app }) : "";
  }, [page.html, wears, css, theme, fonts, faces, app]);
  const ground = wears === "brainstorm" ? PAPER_GROUND[theme] : LOOK_GROUND[wears];
  // A new document is a new load: the spinner covers the turn from one theme to the other.
  useEffect(() => setLoaded(false), [html]);
  return (
    // The model writes the layout, and some pages run edge to edge: a margin of the paper's
    // own ground (the look's --paper) keeps the window's edge from clipping a folio's first letter.
    <div
      // A short screen keeps the side margin and gives the paper the top and bottom ones.
      className="relative flex min-h-0 flex-1 p-2 sm:p-4 short:py-0"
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
