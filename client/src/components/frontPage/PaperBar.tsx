import { useRef, type ComponentType, type ReactNode, type RefObject } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Ellipsis,
  Info,
  Link2,
  Loader2,
  Settings2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Newsstand, namesOf, type StandPaper } from "@/components/frontPage/Newsstand";
import { useCopied } from "@/hooks/useCopied";
import { cn } from "@/lib/utils";

/** What of the bar's is open: one thing at a time. */
export type BarOpen = "papers" | "action" | "menu" | "about" | null;

/** The one thing there is to do about the reader's paper, or that is being done. */
export interface BarAction {
  /** Tells one action from the next: a new one brings the bars back. */
  kind: string;
  label: string;
  /** Said to a screen reader and a pointer, where the label alone doesn't say it all. */
  says?: string;
  state: "do" | "busy" | "trouble" | "done";
  icon?: ComponentType<{ className?: string }>;
  /** What a press does; with `details`, a press opens those instead. */
  onPress?: () => void;
  details?: {
    title: string;
    body: ReactNode;
    /** It opens by itself, so it takes nothing from what the reader is at, and stays until it is answered. */
    quiet?: boolean;
  };
}

/** Under the button it came from on a wide screen, up from the foot of a narrow one. */
function Reveal({
  narrow,
  open,
  onClose,
  from,
  title,
  titled = false,
  align,
  testId,
  quiet = false,
  children,
}: {
  narrow: boolean;
  open: boolean;
  onClose: () => void;
  from: RefObject<HTMLButtonElement>;
  title: string;
  /** The title is on it to read, too: always so on a narrow screen. */
  titled?: boolean;
  align: "start" | "end";
  testId: string;
  quiet?: boolean;
  children: ReactNode;
}) {
  const giveBack = (event: Event) => {
    event.preventDefault();
    from.current?.focus({ preventScroll: true });
  };
  if (narrow) {
    return (
      <Drawer open={open} onOpenChange={(next) => !next && onClose()} shouldScaleBackground={false}>
        <DrawerContent
          aria-describedby={undefined}
          className="bg-card pb-[env(safe-area-inset-bottom)] outline-none"
          onCloseAutoFocus={giveBack}
          data-testid={testId}
        >
          <DrawerTitle className="px-4 pb-1 pt-4 text-base">{title}</DrawerTitle>
          <div className="relative max-h-[70dvh] overflow-y-auto">
            <div className="mx-auto w-full max-w-lg">{children}</div>
          </div>
        </DrawerContent>
      </Drawer>
    );
  }
  return (
    // Modal: a press on the paper is in another document, and would never be seen to close it.
    <Popover modal={!quiet} open={open} onOpenChange={(next) => !next && onClose()}>
      <PopoverAnchor virtualRef={from as RefObject<HTMLButtonElement>} />
      <PopoverContent
        align={align}
        sideOffset={8}
        collisionPadding={8}
        aria-label={title}
        className="w-96 overflow-hidden rounded-xl p-0"
        onOpenAutoFocus={quiet ? (event) => event.preventDefault() : undefined}
        onInteractOutside={quiet ? (event) => event.preventDefault() : undefined}
        onCloseAutoFocus={quiet ? (event) => event.preventDefault() : giveBack}
        data-testid={testId}
      >
        <div className="relative max-h-[min(70vh,35rem)] overflow-y-auto">
          {titled && <h2 className="px-4 pt-4 text-base font-semibold text-foreground">{title}</h2>}
          {children}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * The Observer's one bar: which paper this is and the way to the others, the one thing there is
 * to do (when there is one), the paper's own actions in words, and "Your paper".
 */
export function PaperBar({
  narrow,
  title,
  papers,
  current,
  onPick,
  action,
  link,
  onDownload,
  about,
  open,
  onOpen,
  panelOpen,
  panelId,
  onTogglePanel,
}: {
  /** No room beside the paper: what the bar opens comes up from the foot of the screen. */
  narrow: boolean;
  /** The page's name for a screen reader: the day on it. */
  title: string;
  papers: readonly StandPaper[];
  /** The paper on the page; a day there is none for is in none of `papers`. */
  current: string;
  onPick: (day: string) => void;
  action: BarAction | null;
  /** This paper's public address; null while it has none. */
  link: string | null;
  /** Null with no paper to save. */
  onDownload: (() => void) | null;
  about: ReactNode;
  open: BarOpen;
  onOpen: (open: BarOpen) => void;
  panelOpen: boolean;
  panelId: string;
  onTogglePanel: () => void;
}) {
  const date = useRef<HTMLButtonElement>(null);
  const act = useRef<HTMLButtonElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const { copied, failed, copy } = useCopied();
  const close = () => onOpen(null);
  const at = papers.findIndex((p) => p.day === current);
  const here = at < 0 ? null : papers[at];
  const names = here && namesOf(here);
  const turn = (label: string, to: StandPaper | undefined, icon: ReactNode, testId: string) => (
    <Button
      variant="ghost"
      size="icon"
      className="hidden h-9 w-9 shrink-0 text-muted-foreground lg:inline-flex"
      aria-label={label}
      title={to ? `${label}: ${to.date}` : label}
      disabled={!to}
      onClick={() => to && onPick(to.day)}
      data-testid={testId}
    >
      {icon}
    </Button>
  );
  const small = "h-9 shrink-0 gap-1.5 px-2.5 text-sm shadow-none hover:shadow-none sm:px-3";
  const Icon = action?.icon;
  const icon =
    action?.state === "busy" ? (
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
    ) : action?.state === "trouble" ? (
      <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
    ) : action?.state === "done" ? (
      <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
    ) : (
      Icon && <Icon className="hidden h-4 w-4 sm:block" />
    );

  return (
    <div className="flex h-12 items-center gap-0.5 px-2 sm:gap-1 sm:px-4 short:h-10" data-testid="front-page-header">
      <h1 className="sr-only" data-testid="front-page-day">
        {title}
      </h1>
      <nav aria-label="Editions" className="flex min-w-0 flex-1 items-center">
        {papers.length > 1 &&
          turn(
            "The paper before",
            papers[at + 1],
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />,
            "front-page-older",
          )}
        {papers.length > 0 ? (
          <Button
            ref={date}
            variant="ghost"
            className="h-9 min-w-0 gap-1.5 px-2 text-base font-semibold"
            aria-haspopup="dialog"
            aria-expanded={open === "papers"}
            aria-label={here ? `${here.label}, ${here.date}. Choose a paper` : undefined}
            onClick={() => onOpen("papers")}
            data-testid="front-page-date"
          >
            <span className="truncate">{here ? (narrow ? here.label : names!.name) : "Your papers"}</span>
            {!narrow && names?.rest && <span className="truncate font-normal text-muted-foreground">{names.rest}</span>}
            <ChevronDown
              className={cn(
                "h-4 w-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
                open === "papers" && "rotate-180",
              )}
              aria-hidden="true"
            />
          </Button>
        ) : (
          <span className="truncate px-2 text-base font-semibold text-foreground">The Observer</span>
        )}
        {papers.length > 1 &&
          turn(
            "The paper after",
            at > 0 ? papers[at - 1] : undefined,
            <ChevronRight className="h-4 w-4" aria-hidden="true" />,
            "front-page-newer",
          )}
      </nav>

      {action &&
        (action.state === "done" ? (
          <span
            role="status"
            className="flex h-9 shrink-0 items-center gap-1.5 px-2 text-sm text-muted-foreground"
            data-testid="front-page-action"
          >
            {icon} {action.label}
          </span>
        ) : (
          <Button
            ref={act}
            size="sm"
            variant={action.state === "do" ? "primary" : "secondary"}
            className={small}
            title={action.says}
            aria-label={action.says ? `${action.label}: ${action.says}` : undefined}
            aria-haspopup={action.details ? "dialog" : undefined}
            aria-expanded={action.details ? open === "action" : undefined}
            disabled={!action.details && !action.onPress}
            onClick={() => (action.details ? onOpen(open === "action" ? null : "action") : action.onPress?.())}
            data-testid="front-page-action"
          >
            {icon} {action.label}
          </Button>
        ))}

      {(onDownload || link) && (
        <DropdownMenu
          open={open === "menu"}
          onOpenChange={(next) => (next ? onOpen("menu") : open === "menu" && close())}
        >
          <DropdownMenuTrigger asChild>
            <Button
              ref={more}
              variant="ghost"
              size="icon"
              className="h-9 w-9 shrink-0 text-muted-foreground"
              aria-label="More for this paper"
              title="More"
              data-testid="front-page-more"
            >
              <Ellipsis className="h-5 w-5" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            {link && (
              <DropdownMenuItem
                className="gap-2.5 py-2.5"
                onSelect={(event) => {
                  // It stays up to say so.
                  event.preventDefault();
                  void copy(link);
                }}
                data-testid="front-page-copy-link"
              >
                {copied ? <Check className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}
                {copied ? "Link copied" : failed ? "Couldn't copy" : "Copy link"}
              </DropdownMenuItem>
            )}
            {onDownload && (
              <>
                <DropdownMenuItem className="gap-2.5 py-2.5" onSelect={onDownload} data-testid="front-page-download">
                  <Download className="h-4 w-4" /> Download
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="gap-2.5 py-2.5"
                  onSelect={() => onOpen("about")}
                  data-testid="front-page-info"
                >
                  <Info className="h-4 w-4" /> About this edition
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <Button
        variant={panelOpen ? "secondary" : "ghost"}
        size="sm"
        className={cn(small, "text-foreground")}
        onClick={onTogglePanel}
        aria-expanded={panelOpen}
        aria-controls={panelOpen ? panelId : undefined}
        data-testid="front-page-panel-toggle"
      >
        <Settings2 className="hidden h-4 w-4 sm:block" aria-hidden="true" />
        <span>Your paper</span>
      </Button>

      <Reveal
        narrow={narrow}
        open={open === "papers"}
        onClose={close}
        from={date}
        title="Your papers"
        align="start"
        testId="front-page-papers"
      >
        <Newsstand
          papers={papers}
          current={current}
          onPick={(day) => {
            close();
            if (day !== current) onPick(day);
          }}
        />
      </Reveal>
      <Reveal
        narrow={narrow}
        open={open === "action" && !!action?.details}
        onClose={close}
        from={act}
        title={action?.details?.title ?? ""}
        titled
        align="end"
        testId="front-page-action-details"
        quiet={action?.details?.quiet}
      >
        <div className="p-4">{action?.details?.body}</div>
      </Reveal>
      <Reveal
        narrow={narrow}
        open={open === "about"}
        onClose={close}
        from={more}
        title="About this edition"
        titled
        align="end"
        testId="front-page-info-panel"
      >
        <div className="p-4">{about}</div>
      </Reveal>
    </div>
  );
}
