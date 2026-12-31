/**
 * What stands around anything being written on the Create page: the way back, whether it is kept, what
 * it is, the drafts, and Publish. One screen tall, as Messages is, and on a phone held to what shows
 * above the keyboard, so an article's formatting stands just over it.
 */
import { useEffect, useMemo, useState, type ReactNode, type RefObject } from "react";
import {
  ArrowLeft,
  AudioLines,
  CalendarDays,
  ChevronDown,
  Ellipsis,
  FileText,
  Image,
  ListChecks,
  MessageSquare,
  Video,
  type LucideIcon,
} from "lucide-react";
import { Link } from "wouter";
import { BrainLogo } from "@/components/BrainLogo";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FEATURES } from "@/config/featureFlags";
import { useAssistant } from "@/hooks/useAssistant";
import { useIsMobile } from "@/hooks/use-mobile";
import { useBackToClose } from "@/hooks/useBackToClose";
import { useAssistantPage } from "@/hooks/useAssistantPage";
import { useEditingText } from "@/hooks/useEditingText";
import { useGoBack } from "@/hooks/useGoBack";
import { useKeyboardViewport } from "@/hooks/useKeyboardViewport";
import type { PieceKind } from "@/lib/turnInto";
import { cn } from "@/lib/utils";

/** What this is, and what else it could be. */
export interface Kinds {
  now: PieceKind;
  /** Without it, it is past being anything else: what is published already, or begun to be. */
  pick?: (kind: PieceKind) => void;
  /** How many drafts are kept. */
  drafts: number;
  /** Said where what this was turned from is still there. */
  note?: string;
}

const KINDS: { kind: PieceKind; label: string; Icon: LucideIcon }[] = [
  { kind: "post", label: "Post", Icon: MessageSquare },
  { kind: "article", label: "Article", Icon: FileText },
  { kind: "photos", label: "Photos", Icon: Image },
  { kind: "video", label: "Video", Icon: Video },
  { kind: "audio", label: "Audio", Icon: AudioLines },
];
const kindsHere = () => (FEATURES.photos ? KINDS : KINDS.slice(0, 2));
/** Those made less often, in a menu after the rest. */
const MORE = [
  { kind: "event", label: "Event", hint: "Something people can come to", Icon: CalendarDays },
  { kind: "poll", label: "Poll", hint: "A question people vote on", Icon: ListChecks },
] as const;
const moreHere = () => MORE.filter(({ kind }) => (kind === "event" ? FEATURES.chatEvents : FEATURES.chatPolls));

/** The rest of them; what it is, where it is one of those. */
function MoreKinds({ now, pick, tab }: Pick<Kinds, "now" | "pick"> & { tab?: boolean }) {
  const all = moreHere();
  if (!pick || !all.length) return null;
  const one = all.find(({ kind }) => kind === now);
  const { Icon, label } = one ?? { Icon: Ellipsis, label: "More" };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={tab ? tabLook(!!one) : pillLook(!!one)}
        aria-label={one ? `${label}, or something else` : "More to make"}
        data-testid="create-more"
      >
        <Icon className={tab ? "h-5 w-5" : "h-4 w-4"} aria-hidden />
        <span className="flex items-center gap-0.5">
          {label}
          <ChevronDown className="h-3 w-3 opacity-60" aria-hidden />
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 rounded-xl p-1.5">
        {all.map(({ kind, label, hint, Icon }) => (
          <DropdownMenuItem
            key={kind}
            className="min-h-12 gap-3 rounded-lg px-3"
            onSelect={() => kind !== now && pick(kind)}
            data-testid={`create-${kind}`}
          >
            <Icon className="h-5 w-5 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden />
            <span>
              <span className="block text-sm font-medium">{label}</span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">{hint}</span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const tabLook = (is: boolean) =>
  cn(
    "flex min-h-[3.25rem] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/50",
    is
      ? "bg-brand-primary/10 text-brand-link"
      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white",
  );
const pillLook = (is: boolean) =>
  cn(
    "flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/50",
    is
      ? "bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-slate-100"
      : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white",
  );

/** On anything the bar has no room for them in: a row of tabs, each as wide as the next. */
function KindTabs({ now, pick }: Kinds) {
  if (!pick) return null;
  return (
    <div
      role="group"
      aria-label="What you're making"
      className={cn("mx-auto flex max-w-xl gap-0.5 px-2 pt-2", FEATURES.photos ? "xl:hidden" : "md:hidden")}
    >
      {kindsHere().map(({ kind, label, Icon }) => (
        <button
          key={kind}
          type="button"
          aria-pressed={kind === now}
          onClick={() => kind !== now && pick(kind)}
          className={tabLook(kind === now)}
        >
          <Icon className="h-5 w-5" aria-hidden />
          {label}
        </button>
      ))}
      <MoreKinds now={now} pick={pick} tab />
    </div>
  );
}

function KindPicker({ now, pick }: Kinds) {
  if (!pick) return null;
  return (
    <div
      role="group"
      aria-label="What you're making"
      className="flex shrink-0 rounded-full bg-slate-100 p-1 dark:bg-slate-800"
    >
      {kindsHere().map(({ kind, label, Icon }) => (
        <button
          key={kind}
          type="button"
          aria-pressed={kind === now}
          onClick={() => kind !== now && pick(kind)}
          className={pillLook(kind === now)}
          data-testid={`create-${kind}`}
        >
          <Icon className="h-4 w-4" aria-hidden />
          {label}
        </button>
      ))}
      <MoreKinds now={now} pick={pick} />
    </div>
  );
}

const DraftsLink = ({ drafts }: Kinds) =>
  drafts > 0 ? (
    <Button asChild size="sm" variant="ghost" className="shrink-0">
      <Link href="/create/drafts">
        Drafts <span className="font-normal text-slate-500 dark:text-slate-400">{drafts}</span>
      </Link>
    </Button>
  ) : null;

/** On a narrow window, at the head of what scrolls: there to begin with, and out of the way of the words after. */
export function KindRow(kinds: Kinds) {
  return (
    <>
      <KindTabs {...kinds} />
      {kinds.drafts > 0 && (
        <div className="flex justify-end px-3 pt-3 md:hidden">
          <DraftsLink {...kinds} />
        </div>
      )}
      {kinds.note && (
        <p role="status" className="px-4 pt-4 text-center text-sm text-slate-600 dark:text-slate-300">
          {kinds.note}
        </p>
      )}
    </>
  );
}

export function WriteFrame({
  page,
  kinds,
  title,
  begun,
  held = true,
  status,
  mark,
  helped,
  onHelp,
  suggested = "[data-offered]",
  publish,
  onBack,
  children,
}: {
  page: RefObject<HTMLDivElement>;
  kinds: Kinds;
  /** What the page is called to whoever can't see it. */
  title: string;
  /** Something is written in it, so it is among the drafts as it is left. */
  begun: boolean;
  /** Held above the phone's keyboard; not while something is open over it. */
  held?: boolean;
  status: ReactNode;
  mark?: ReactNode;
  /** Whether the chat is open beside it, and how it is opened and shut. */
  helped: boolean;
  onHelp: (open: boolean) => void;
  /** Where on the page what the chat suggests is shown. */
  suggested?: string;
  publish: ReactNode;
  onBack?: () => void;
  children: ReactNode;
}) {
  const editing = useEditingText();
  useKeyboardViewport(editing && held, page);
  const goBack = useGoBack();

  // The chat's room beside what is being written.
  const assistant = useAssistant();
  const [panel, setPanel] = useState<HTMLElement | null>(null);
  const room = useAssistantPage();
  // Below this it covers the page: Back puts it away, and the page stays.
  const covers = useIsMobile(1024);
  useBackToClose(helped && covers, () => onHelp(false));
  const beside = useMemo(
    () => ({
      element: panel,
      open: () => onHelp(true),
      close: () => onHelp(false),
      show: () => {
        // Over the page rather than beside it, it is put away to see it.
        if (covers) onHelp(false);
        requestAnimationFrame(() => page.current?.querySelector(suggested)?.scrollIntoView({ block: "center" }));
      },
    }),
    [panel, onHelp, page, suggested, covers],
  );
  useEffect(() => room?.beside(beside), [room, beside]);
  useEffect(() => () => room?.beside(null), [room]);
  return (
    <div
      ref={page}
      className={cn(
        "relative flex flex-col bg-background text-foreground",
        // As pages/AssistantPage has it: the phone's tab bar steps aside while a field has focus.
        editing
          ? "mb-[calc(-1*var(--bs-chrome-tabbar,0px))] h-[calc(100dvh-var(--bs-bottom-chrome,0px)+var(--bs-chrome-tabbar,0px))]"
          : "h-[calc(100dvh-var(--bs-bottom-chrome,0px))]",
      )}
      data-testid="page-create"
    >
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-2 sm:px-4">
        <h1 className="sr-only">{title}</h1>
        {/* The picker in the middle of the bar, whatever stands at either end. */}
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Back"
            title="Back"
            className="shrink-0"
            onClick={() => {
              onBack?.();
              goBack(begun || kinds.drafts ? "/create/drafts" : "/dashboard");
            }}
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </Button>
          <p role="status" className="min-w-0 truncate text-sm text-slate-500 dark:text-slate-400">
            {status}
          </p>
          {mark}
        </div>
        <div className={cn("hidden", FEATURES.photos ? "xl:block" : "md:block")}>
          <KindPicker {...kinds} />
        </div>
        <div className="flex shrink-0 items-center justify-end gap-2 md:flex-1">
          <span className="hidden md:block">
            <DraftsLink {...kinds} />
          </span>
          {assistant && (
            <Button
              size="sm"
              variant="outline"
              aria-expanded={helped}
              onClick={() => (helped ? onHelp(false) : assistant.open())}
              className="gap-1.5"
              data-testid="write-help"
            >
              <span aria-hidden className="flex">
                <BrainLogo size={16} />
              </span>
              Help
            </Button>
          )}
          {publish}
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        {children}
        {helped && (
          <aside
            ref={setPanel}
            aria-label="Help from Brainstorm"
            className="absolute inset-x-0 bottom-0 top-14 z-40 border-border bg-background shadow-2xl md:left-auto md:w-[26rem] md:border-l lg:static lg:z-auto lg:w-[24rem] lg:shrink-0 lg:shadow-none"
          />
        )}
      </div>
    </div>
  );
}
